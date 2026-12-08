"use strict";
// All infrastructure belongs exclusively to this invocation. No existing containers are stopped.
const { spawn, spawnSync } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const { createServer } = require('node:http');
const net = require('node:net');
const path = require('node:path');
const fs = require('node:fs');
const root = path.resolve(__dirname, '..');
const nonce = randomBytes(8).toString('hex');
const containers = [], children = [];
let upstream, interrupted = false, cleaned = false;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
function docker(args, env = process.env, quiet = false) {
  const r = spawnSync('docker', args, { cwd: root, env, encoding: 'utf8', windowsHide: true, timeout: 180000 });
  if (r.status !== 0 || r.error) throw new Error(`Docker ${args[0]} failed. Check Docker and available ports/images.`);
  if (!quiet && r.stderr) process.stderr.write(r.stderr);
  return r.stdout.trim();
}
function start(command, args, cwd, env, name, shell = false) {
  const child = spawn(command, args, { cwd, env, stdio: 'inherit', windowsHide: true, shell });
  const entry = { child, name, result: null };
  children.push(entry);
  entry.done = new Promise(resolve => {
    child.once('error', () => { entry.result = 1; resolve(1); });
    child.once('exit', code => { entry.result = code ?? 1; resolve(entry.result); });
  });
  return entry;
}
async function command(command, args, cwd, env, name, shell = false) {
  const job = start(command, args, cwd, env, name, shell);
  if (await job.done !== 0) throw new Error(`${name} failed.`);
}
function checkChildren() {
  if (interrupted) throw new Error('Interrupted.');
  for (const x of children) if (x.name.startsWith('service:') && x.result !== null) throw new Error(`${x.name} exited unexpectedly.`);
}
async function until(name, probe, timeout = 60000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    checkChildren();
    try { if (await probe()) return; } catch { /* readiness only */ }
    await sleep(500);
  }
  throw new Error(`${name} not ready.`);
}
async function free(port) {
  await new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', () => reject(new Error(`Port ${port} is occupied. Stop the application process, not the normal Docker infrastructure.`)));
    s.listen(port, '127.0.0.1', () => s.close(resolve));
  });
}
function stopChild(entry) {
  const { child } = entry;
  if (!child.pid || entry.result !== null || child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true, timeout: 10000 });
  else child.kill('SIGTERM');
}
function cleanup() {
  if (cleaned) return; cleaned = true;
  for (const c of [...children].reverse()) stopChild(c);
  if (upstream) { upstream.closeAllConnections?.(); upstream.close(); }
  for (const id of containers.reverse()) {
    // IDs returned by docker run in this invocation only; --rm removes those disposable containers.
    const r = spawnSync('docker', ['stop', '-t', '5', id], { stdio: 'ignore', windowsHide: true, timeout: 20000 });
    if (r.status !== 0) console.error(`Could not stop owned E2E container ${id}. Inspect it manually.`);
  }
}
for (const signal of ['SIGINT','SIGTERM']) process.once(signal, () => { interrupted = true; cleanup(); process.exitCode = 1; });
async function main() {
  if (process.version !== 'v24.21.0') throw new Error('Expected Node.js v24.21.0.');
  for (const file of ['apps/api/dist/main.js','apps/worker/dist/index.js','apps/web/.next/BUILD_ID','node_modules/@playwright/test/cli.js']) {
    if (!fs.existsSync(path.join(root,file))) throw new Error(`Missing ${file}; build Nexus and install Playwright first.`);
  }
  for (const port of [3000,3001,4100,55433,56380]) await free(port);
  const password = randomBytes(24).toString('hex');
  const db = `postgresql://nexus_e2e:${password}@127.0.0.1:55433/nexus_e2e?schema=public`;
  const env = { ...process.env, DATABASE_URL: db, NODE_ENV:'test', PORT:'3001',
    REDIS_HOST:'127.0.0.1', REDIS_PORT:'56380', NEXUS_WEB_ORIGIN:'http://localhost:3000',
    JWT_SECRET:randomBytes(48).toString('hex'), NEXUS_CREDENTIAL_MASTER_KEY:randomBytes(32).toString('base64'),
    NEXUS_ALLOW_LOCAL_TEST_HTTP:'true', NEXUS_ALLOW_CREDENTIAL_LOCAL_TEST_HTTP:'true',
    NEXT_PUBLIC_API_URL:'http://localhost:3001', NEXT_TELEMETRY_DISABLED:'1' };
  delete env.NEXUS_ANALYTICS_TEST_DATABASE_URL; delete env.NEXUS_QUEUE_FAILURE_TEST;
  const pg = docker(['run','--rm','-d','--name',`nexus-e2e-pg-${nonce}`,'--label',`nexus.e2e=${nonce}`,'-p','127.0.0.1:55433:5432','-e','POSTGRES_USER=nexus_e2e','-e','POSTGRES_DB=nexus_e2e','-e','POSTGRES_PASSWORD','postgres:17-alpine'], {...process.env, POSTGRES_PASSWORD:password});
  if (!/^[a-f0-9]{64}$/.test(pg)) throw new Error('Unexpected Docker container ID.'); containers.push(pg);
  const redis = docker(['run','--rm','-d','--name',`nexus-e2e-redis-${nonce}`,'--label',`nexus.e2e=${nonce}`,'-p','127.0.0.1:56380:6379','redis:7-alpine']);
  if (!/^[a-f0-9]{64}$/.test(redis)) throw new Error('Unexpected Docker container ID.'); containers.push(redis);
  await until('disposable PostgreSQL',()=>docker(['exec',pg,'pg_isready','-h','127.0.0.1','-U','nexus_e2e','-d','nexus_e2e'],process.env,true).includes('accepting connections'));
  await until('disposable Redis',()=>docker(['exec',redis,'redis-cli','ping'],process.env,true)==='PONG');
  // Require exact loopback fixture before migrations, never the ordinary DATABASE_URL.
  const target = new URL(env.DATABASE_URL);
  if (target.hostname !== '127.0.0.1' || target.port !== '55433' || target.pathname !== '/nexus_e2e' || target.username !== 'nexus_e2e') throw new Error('Unsafe E2E target.');
  await command('pnpm --dir apps/api exec prisma migrate deploy --config prisma7.config.ts', [], root, env, 'E2E migrations', true);
  let hits = 0;
  upstream = createServer((req,res)=>{
    res.setHeader('Content-Type','application/json');
    if (req.method === 'GET' && req.url === '/products') { hits++; res.end(JSON.stringify({ fixture:'nexus-e2e', products:[{ id:1, name:'Synthetic product' }] })); }
    else if (req.method === 'GET' && req.url === '/__qa_count') res.end(JSON.stringify({ hits }));
    else { res.statusCode=404; res.end('{}'); }
  });
  await new Promise((resolve,reject)=>{ upstream.once('error',reject); upstream.listen(4100,'127.0.0.1',resolve); });
  start(process.execPath,['dist/main.js'],path.join(root,'apps/api'),env,'service:API');
  start(process.execPath,['dist/index.js'],path.join(root,'apps/worker'),env,'service:worker');
  const webEnv={...process.env,NODE_ENV:'production',NEXT_PUBLIC_API_URL:'http://localhost:3001',NEXT_TELEMETRY_DISABLED:'1',PORT:'3000'};
  for (const key of ['DATABASE_URL','JWT_SECRET','NEXUS_CREDENTIAL_MASTER_KEY','NEXUS_ANALYTICS_TEST_DATABASE_URL','NEXUS_ALLOW_LOCAL_TEST_HTTP','NEXUS_ALLOW_CREDENTIAL_LOCAL_TEST_HTTP']) delete webEnv[key];
  start(process.execPath,['node_modules/next/dist/bin/next','start','--hostname','127.0.0.1','--port','3000'],path.join(root,'apps/web'),webEnv,'service:web');
  const ready=async url => (await fetch(url,{signal:AbortSignal.timeout(2000),redirect:'manual'})).ok;
  await until('API',()=>ready('http://127.0.0.1:3001/'));
  await until('Web',()=>ready('http://127.0.0.1:3000/login'));
  console.log('E2E infrastructure ready: dedicated PostgreSQL 55433, Redis 56380, mock 4100.');
  await command(process.execPath,['node_modules/@playwright/test/cli.js','test','--config','playwright.config.cjs'],root,{...webEnv,NEXUS_E2E_ACTIVE:'1'},'Playwright');
  checkChildren();
  console.log('E2E BROWSER SUITE PASSED');
}
main().catch(error=>{ console.error(error.message); process.exitCode=1; }).finally(cleanup);
