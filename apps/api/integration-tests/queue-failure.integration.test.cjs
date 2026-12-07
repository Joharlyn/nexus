'use strict';
require('reflect-metadata');
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { createServer } = require('node:http');
const { once } = require('node:events');
const { performance } = require('node:perf_hooks');
const { setTimeout: sleep } = require('node:timers/promises');
const { PrismaClient } = require('@nexus/database');
const { PrismaPg } = require('@prisma/adapter-pg');
const { Queue, Worker } = require('bullmq');
const { ExecutionEngine, EXECUTION_QUEUE_NAME, EXECUTION_JOB_NAME } = require('@nexus/execution-engine');
const { ExecutionService } = require('../dist/execution/execution.service.js');
const { ExecutionQueueService } = require('../dist/execution/execution-queue.service.js');
const { PrismaExecutionStore } = require('../../worker/dist/prisma-execution-store.js');

const NAME = 'nexus-reliability-redis-test';
const PORT = 56379;
const connection = { host: '127.0.0.1', port: PORT };
const queueError = 'Execution queue acknowledgment was not confirmed.';
const safeFailure = 'Execution could not be confirmed in the queue before processing.';
function docker(...args) { return execFileSync('docker', args, { encoding: 'utf8', timeout: 20000, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }).trim(); }
function inspect(id) { return JSON.parse(docker('inspect', id))[0]; }
async function eventually(fn, label, ms = 15000) {
  const until = performance.now() + ms;
  do { if (await fn()) return; await sleep(100); } while (performance.now() < until);
  throw new Error(`Timed out: ${label}`);
}
function restoreEnv(key, value) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }

// Intentionally opt-in, outside Jest and unit-test globs. No fallback to application credentials.
test('isolated real Redis outage, recovery, delivery and PostgreSQL compensation', { timeout: 120000 }, async () => {
  assert.equal(process.env.NEXUS_QUEUE_FAILURE_TEST, '1', 'Explicit NEXUS_QUEUE_FAILURE_TEST=1 required.');
  const url = new URL(process.env.NEXUS_ANALYTICS_TEST_DATABASE_URL || '');
  assert.equal(url.protocol, 'postgresql:');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.port, '55432');
  assert.equal(url.pathname, '/nexus_analytics_test');
  assert.equal(url.username, 'nexus_test');
  assert.deepEqual([...url.searchParams], [['schema', 'public']]);
  const info = inspect(NAME);
  assert.equal(info.Name, '/' + NAME);
  assert.equal(info.Config.Image, 'redis:7-alpine');
  assert.equal(info.Config.Labels?.['nexus.integration'], 'queue-failure');
  assert.deepEqual(info.HostConfig.PortBindings, { '6379/tcp': [{ HostIp: '127.0.0.1', HostPort: String(PORT) }] });
  assert.equal(info.State.Running, true);
  const containerId = info.Id;
  assert.equal(docker('exec', containerId, 'redis-cli', 'PING'), 'PONG');
  assert.equal(docker('exec', containerId, 'redis-cli', 'DBSIZE'), '0', 'Use a fresh disposable Redis container, not an existing populated queue.');
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url.href, connectionTimeoutMillis: 5000 }) });
  const oldHost = process.env.REDIS_HOST, oldPort = process.env.REDIS_PORT;
  const tag = `queue-qa-${randomUUID()}`;
  const requests = [];
  const server = createServer((req, res) => { requests.push([req.method, req.url]); req.resume(); res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"ok":true}'); });
  let producer, cold, observer, worker, workspaceCreated = false, userCreated = false, stopped = false;
  const allowedJobs = new Set();
  const processed = new Set();
  const failedJobs = [];
  const read = id => db.workflowExecution.findUniqueOrThrow({ where: { id }, include: { steps: { orderBy: { sequence: 'asc' } } } });
  const openObserver = () => {
    const q = new Queue(EXECUTION_QUEUE_NAME, { connection: { ...connection, enableOfflineQueue: false, maxRetriesPerRequest: 0, commandTimeout: 4000 } });
    q.on('error', () => {});
    return q;
  };
  async function readyProbe(service, id) {
    try { await service.enqueue(id); return true; } catch (err) { assert.equal(err.message, queueError); return false; }
  }
  try {
    await db.$connect();
    assert.deepEqual(await db.$queryRaw`SELECT current_database() AS name, current_user::text AS role`, [{ name: 'nexus_analytics_test', role: 'nexus_test' }]);
    process.env.REDIS_HOST = connection.host; process.env.REDIS_PORT = String(PORT);
    server.listen(0, '127.0.0.1'); await once(server, 'listening');
    await db.user.create({ data: { id: tag, name: 'Queue QA', email: `${tag}@example.invalid`, passwordHash: 'not-a-real-password-hash' } }); userCreated = true;
    await db.workspace.create({ data: { id: tag, name: 'Queue QA', slug: tag, memberships: { create: { userId: tag, role: 'OWNER' } } } }); workspaceCreated = true;
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const api = await db.api.create({ data: { name: 'Local queue QA', baseUrl, workspaceId: tag, createdById: tag, endpoints: { create: { name: 'POST', method: 'POST', path: '/queue-test' } } }, include: { endpoints: true } });
    const definition = { nodes: [
      { id: 'start', type: 'start', position: { x: 0, y: 0 }, data: { label: 'Start' } },
      { id: 'http', type: 'httpRequest', position: { x: 100, y: 0 }, data: { label: 'POST', apiId: api.id, endpointId: api.endpoints[0].id, method: 'POST', baseUrl, path: '/queue-test' } },
      { id: 'end', type: 'end', position: { x: 200, y: 0 }, data: { label: 'End' } },
    ], edges: [{ id: 'e1', source: 'start', target: 'http' }, { id: 'e2', source: 'http', target: 'end' }] };
    const wf = await db.workflow.create({ data: { name: 'Queue QA', workspaceId: tag, createdById: tag, versions: { create: { version: 1, status: 'PUBLISHED', publishedAt: new Date(), createdById: tag, definition } } }, include: { versions: true } });
    const dto = { workflowId: wf.id, versionId: wf.versions[0].id };
    producer = new ExecutionQueueService();
    observer = openObserver();
    const probe = `${tag}-probe`;
    await eventually(() => readyProbe(producer, probe), 'initial producer readiness');
    const probeJob = await observer.getJob(probe); assert.ok(probeJob); await probeJob.remove();
    await observer.close(); observer = undefined;
    const svc = new ExecutionService(db, producer);

    // Stop exactly the pre-verified disposable Redis container. PostgreSQL stays up.
    stopped = true; docker('stop', '-t', '1', containerId);
    assert.equal(inspect(containerId).State.Running, false);
    const before = performance.now();
    const outage = await svc.create(tag, dto);
    const elapsed = performance.now() - before;
    assert.ok(elapsed < 10000, `Outage service call exceeded test tolerance: ${elapsed} ms`);
    const compensated = await read(outage.id);
    assert.equal(outage.status, 'FAILED'); assert.equal(compensated.status, 'FAILED');
    assert.equal(compensated.error, safeFailure); assert.equal(compensated.startedAt, null); assert.ok(compensated.finishedAt); assert.equal(compensated.durationMs, 0);
    assert.deepEqual(compensated.steps.map(s => s.status), ['SKIPPED', 'SKIPPED', 'SKIPPED']);
    assert.ok(compensated.steps.every(s => s.startedAt === null && s.finishedAt && s.durationMs === 0));
    assert.equal(requests.length, 0);
    console.log(`Redis stopped: service returned FAILED with 3 SKIPPED steps in ${Math.round(elapsed)} ms; no POST.`);
    cold = new ExecutionQueueService();
    const coldStart = performance.now();
    await assert.rejects(cold.enqueue(`${tag}-cold-offline`), { message: queueError });
    assert.ok(performance.now() - coldStart < 6000);
    console.log('Producer constructed during outage rejected enqueue safely.');

    docker('start', containerId); stopped = false;
    await eventually(() => { try { return docker('exec', containerId, 'redis-cli', 'PING') === 'PONG'; } catch { return false; } }, 'Redis restart');
    observer = openObserver();
    const recoveryProbe = `${tag}-recovery`;
    await eventually(() => readyProbe(producer, recoveryProbe), 'warm producer reconnection', 20000);
    const recoveredJob = await observer.getJob(recoveryProbe); assert.ok(recoveredJob); await recoveredJob.remove();
    console.log('Original producer reconnected without service restart.');
    // Cold initialization may permanently reject; explicitly report rather than assume recovery.
    const coldProbe = `${tag}-cold-probe`;
    let coldRecovered = false;
    try { await eventually(() => readyProbe(cold, coldProbe), 'cold producer recovery', 5000); coldRecovered = true; } catch (err) { if (err.message !== 'Timed out: cold producer recovery') throw err; }
    if (coldRecovered) { const j = await observer.getJob(coldProbe); assert.ok(j); await j.remove(); console.log('Cold-start producer recovered.'); }
    else { console.log('Cold-start producer did not recover within probe window; restarting producer.'); await cold.onModuleDestroy(); cold = new ExecutionQueueService(); await eventually(() => readyProbe(cold, coldProbe), 'fresh producer readiness'); const j = await observer.getJob(coldProbe); assert.ok(j); await j.remove(); }
    await cold.onModuleDestroy(); cold = undefined;
    assert.ok(!(await observer.getJob(`${tag}-cold-offline`)));

    const normal = await svc.create(tag, dto);
    assert.equal(normal.status, 'PENDING');
    const job = await observer.getJob(normal.id); assert.ok(job); assert.equal(job.name, EXECUTION_JOB_NAME); assert.deepEqual(job.data, { executionId: normal.id });
    // Deliberate late delivery: no retry of the creation request.
    await producer.enqueue(outage.id);
    allowedJobs.add(normal.id); allowedJobs.add(outage.id);
    const engine = new ExecutionEngine(new PrismaExecutionStore(db), (url, init) => fetch(url, init));
    worker = new Worker(EXECUTION_QUEUE_NAME, async job => {
      assert.ok(allowedJobs.has(job.id), 'Unexpected job on isolated queue');
      assert.equal(job.data.executionId, job.id);
      await engine.run(job.data.executionId);
    }, { connection, concurrency: 4 });
    worker.on('error', () => {});
    worker.on('completed', job => processed.add(job.id));
    worker.on('failed', job => failedJobs.push(job?.id));
    await eventually(() => { assert.deepEqual(failedJobs, []); return processed.size === 2; }, 'normal and late job delivery', 20000);
    const completed = await read(normal.id);
    assert.equal(completed.status, 'COMPLETED', completed.error || 'Normal execution failed');
    assert.deepEqual(completed.steps.map(s => s.status), ['SUCCESS', 'SUCCESS', 'SUCCESS']);
    assert.deepEqual(await read(outage.id), compensated);
    assert.deepEqual(requests, [['POST', '/queue-test']]);
    console.log('Real BullMQ worker: normal job COMPLETED; late compensated job unchanged; exactly one POST.');
    await worker.close(); worker = undefined;

    // Inject a lost acknowledgement AFTER a real database claim; no step or terminal overwrite.
    const claimSvc = new ExecutionService(db, { enqueue: async id => { assert.equal(await new PrismaExecutionStore(db).tryClaimExecution(id, new Date()), true); throw new Error('synthetic lost acknowledgment'); } });
    const claimed = await claimSvc.create(tag, dto);
    assert.equal(claimed.status, 'RUNNING'); assert.ok(claimed.startedAt); assert.equal(claimed.finishedAt, null);
    assert.deepEqual(claimed.steps.map(s => s.status), ['PENDING', 'PENDING', 'PENDING']);
    assert.equal(requests.length, 1);
    console.log('Injected acknowledgment loss after real claim: RUNNING and pending steps preserved.');

    // Inject a failure after BOTH real transaction writes, then prove PostgreSQL rolls them back.
    let injected = false;
    const rollbackDb = {
      workspaceMember: db.workspaceMember, workflow: db.workflow, workflowExecution: db.workflowExecution,
      $transaction: cb => db.$transaction(tx => cb({ workflowExecution: tx.workflowExecution, workflowExecutionStep: {
        updateMany: async args => { const changed = await tx.workflowExecutionStep.updateMany(args); assert.equal(changed.count, 3); injected = true; throw new Error('synthetic step persistence failure'); },
      } })),
    };
    const rollbackSvc = new ExecutionService(rollbackDb, { enqueue: async () => { throw new Error('synthetic queue failure'); } });
    let rollbackId;
    await assert.rejects(rollbackSvc.create(tag, dto), err => {
      assert.equal(err.getStatus(), 503); const response = err.getResponse();
      assert.equal(response.message, 'The execution queue outcome could not be confirmed.'); assert.equal(typeof response.executionId, 'string'); rollbackId = response.executionId; return true;
    });
    assert.equal(injected, true);
    const rolledBack = await read(rollbackId);
    assert.equal(rolledBack.status, 'PENDING'); assert.equal(rolledBack.error, null); assert.equal(rolledBack.finishedAt, null);
    assert.deepEqual(rolledBack.steps.map(s => s.status), ['PENDING', 'PENDING', 'PENDING']);
    assert.ok(rolledBack.steps.every(s => s.finishedAt === null)); assert.equal(requests.length, 1);
    console.log('Real PostgreSQL rollback: execution and all three steps remain PENDING; safe 503 includes existing ID.');
  } finally {
    const errors = [];
    const clean = async fn => { try { await fn(); } catch (err) { errors.push(err); } };
    if (stopped) await clean(async () => { docker('start', containerId); });
    if (worker) await clean(() => worker.close());
    if (cold) await clean(() => cold.onModuleDestroy());
    if (producer) await clean(() => producer.onModuleDestroy());
    if (observer) await clean(() => observer.close());
    if (server.listening) await clean(() => new Promise((resolve, reject) => { server.close(err => err ? reject(err) : resolve()); server.closeAllConnections(); }));
    if (workspaceCreated) await clean(async () => { assert.equal((await db.workspace.deleteMany({ where: { id: tag, slug: tag } })).count, 1); assert.equal(await db.workflowExecution.count({ where: { workspaceId: tag } }), 0); });
    if (userCreated) await clean(async () => { assert.equal((await db.user.deleteMany({ where: { id: tag, email: `${tag}@example.invalid` } })).count, 1); });
    await clean(() => db.$disconnect());
    restoreEnv('REDIS_HOST', oldHost); restoreEnv('REDIS_PORT', oldPort);
    if (errors.length) throw new AggregateError(errors, 'Integration cleanup failed. Inspect only the isolated test resources.');
    console.log('Synthetic PostgreSQL fixtures removed; disposable Redis container remains running for explicit cleanup.');
  }
});
