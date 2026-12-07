"use strict";
const { spawnSync } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
function run(executable, args, cwd, env) {
  const result = spawnSync(executable, args, { cwd, env, stdio: 'inherit', windowsHide: true });
  if (result.error || result.signal || result.status !== 0) {
    throw new Error(`Command failed (${result.status ?? result.signal ?? 'spawn error'}).`);
  }
}
function isolatedUrl(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error('Set NEXUS_ANALYTICS_TEST_DATABASE_URL for the dedicated test database.'); }
  if (url.protocol !== 'postgresql:' || url.hostname !== '127.0.0.1' ||
      url.port !== '55432' || url.pathname !== '/nexus_analytics_test' ||
      url.username !== 'nexus_test' || !url.password || url.search !== '?schema=public' || url.hash) {
    throw new Error('Unsafe PostgreSQL test target; expected dedicated loopback database on port 55432.');
  }
  return url.href;
}
function testEnv(url) {
  const env = { ...process.env, NODE_ENV: 'test', NEXUS_WEB_ORIGIN: 'http://localhost:3000',
    REDIS_HOST: '127.0.0.1', REDIS_PORT: '56379', JWT_SECRET: randomBytes(32).toString('hex'),
    NEXUS_CREDENTIAL_MASTER_KEY: randomBytes(32).toString('base64'),
    NEXUS_ALLOW_LOCAL_TEST_HTTP: 'false', NEXUS_ALLOW_CREDENTIAL_LOCAL_TEST_HTTP: 'false' };
  delete env.NEXUS_QUEUE_FAILURE_TEST;
  delete env.DATABASE_URL;
  delete env.NEXUS_ANALYTICS_TEST_DATABASE_URL;
  if (url) { env.DATABASE_URL = url; env.NEXUS_ANALYTICS_TEST_DATABASE_URL = url; }
  return env;
}
function main(mode) {
  if (mode === 'generate') {
    // Generation only: never use a live database or a migration command.
    const env = { ...process.env, DATABASE_URL: 'postgresql://nexus_generate:unused@127.0.0.1:1/nexus_generate?schema=public' };
    const command = 'pnpm --dir apps/api exec prisma generate --config prisma7.config.ts';
    // Fixed command, no user input or credentials are interpolated into a shell.
    const result = spawnSync(command, { shell: true, cwd: root, env, stdio: 'inherit', windowsHide: true });
    if (result.error || result.signal || result.status !== 0) throw new Error('Prisma client generation failed.');
    return;
  }
  if (mode === 'components') {
    for (const group of ['packages/execution-engine', 'packages/database', 'apps/worker', 'apps/web']) {
      console.log(`\n===== TEST: ${group} =====`);
      run(process.execPath, ['--test', `${group}/tests/*.test.cjs`], root, testEnv());
    }
    return;
  }
  if (mode === 'api') {
    const url = isolatedUrl(process.env.NEXUS_ANALYTICS_TEST_DATABASE_URL);
    console.log('Isolated PostgreSQL target verified; test-only secrets provisioned.');
    run(process.execPath, ['--experimental-vm-modules', './node_modules/jest/bin/jest.js', '--coverage', '--runInBand'], path.join(root, 'apps/api'), testEnv(url));
    return;
  }
  throw new Error('Expected generate, components or api.');
}
if (require.main === module) {
  try { main(process.argv[2]); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { isolatedUrl, testEnv };
