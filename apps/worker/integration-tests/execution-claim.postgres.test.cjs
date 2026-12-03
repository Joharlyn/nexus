'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { createServer } = require('node:http');
const { once } = require('node:events');
const { PrismaPg } = require('@prisma/adapter-pg');
const { PrismaClient } = require('@nexus/database');
const { ExecutionEngine } = require('@nexus/execution-engine');
const { PrismaExecutionStore } = require('../dist/prisma-execution-store.js');

// This test is deliberately outside the normal unit-test glob. No fallback to DATABASE_URL.
test('two real PostgreSQL clients acquire one execution and send exactly one local POST', async () => {
  const connectionString = process.env.NEXUS_ANALYTICS_TEST_DATABASE_URL;
  assert.ok(connectionString, 'Set NEXUS_ANALYTICS_TEST_DATABASE_URL explicitly.');
  const url = new URL(connectionString);
  assert.equal(url.protocol, 'postgresql:');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.port, '55432');
  assert.equal(url.pathname, '/nexus_analytics_test');
  assert.equal(url.username, 'nexus_test');
  assert.deepEqual([...url.searchParams], [['schema', 'public']]);
  const dbA = new PrismaClient({ adapter: new PrismaPg({ connectionString, connectionTimeoutMillis: 5000 }) });
  const dbB = new PrismaClient({ adapter: new PrismaPg({ connectionString, connectionTimeoutMillis: 5000 }) });
  const workspaceId = `claim-qa-${randomUUID()}`;
  let created = false;
  const requests = [];
  const server = createServer((req, res) => {
    requests.push({ method: req.method, url: req.url });
    req.resume();
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{"ok":true}');
  });
  try {
    await Promise.all([dbA.$connect(), dbB.$connect()]);
    for (const db of [dbA, dbB]) {
      const identity = await db.$queryRaw`SELECT current_database() AS name, current_user::text AS role`;
      assert.deepEqual(identity, [{ name: 'nexus_analytics_test', role: 'nexus_test' }]);
    }
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const destination = `http://127.0.0.1:${server.address().port}/claim-test`;
    await dbA.workspace.create({ data: { id: workspaceId, slug: workspaceId, name: 'Atomic claim integration fixture' } });
    created = true;
    const nodes = ['start', 'httpRequest', 'end'].map(type => ({ id: type, type, data: {} }));
    const execution = await dbA.workflowExecution.create({ data: {
      workspaceId, status: 'PENDING', definition: { nodes, edges: [
        { source: 'start', target: 'httpRequest' }, { source: 'httpRequest', target: 'end' },
      ] }, steps: { create: nodes.map((node, i) => ({
        nodeId: node.id, nodeType: node.type, nodeLabel: node.id, sequence: i + 1,
        method: i === 1 ? 'POST' : null, url: i === 1 ? destination : null,
      })) },
    } });
    let reads = 0;
    let release, rejectBarrier;
    const barrier = new Promise((resolve, reject) => { release = resolve; rejectBarrier = reject; });
    // Keep a rejected barrier handled even if both database reads fail before awaiting it.
    void barrier.catch(() => {});
    const timer = setTimeout(() => rejectBarrier(new Error('Timed out waiting for both PENDING snapshots.')), 10000);
    const claims = [];
    const stores = [new PrismaExecutionStore(dbA), new PrismaExecutionStore(dbB)];
    for (const store of stores) {
      const find = store.findExecution.bind(store);
      const claim = store.tryClaimExecution.bind(store);
      store.findExecution = async id => {
        const snapshot = await find(id);
        assert.equal(snapshot?.status, 'PENDING');
        if (++reads === 2) release();
        await barrier;
        return snapshot;
      };
      store.tryClaimExecution = async (...args) => {
        const won = await claim(...args);
        claims.push(won);
        return won;
      };
    }
    try {
      // Wait for both runs to settle before deleting fixture rows, even on failure.
      const results = await Promise.allSettled(stores.map(store => new ExecutionEngine(store, (url, init) => fetch(url, init)).run(execution.id)));
      for (const result of results) if (result.status === 'rejected') throw result.reason;
    } finally { clearTimeout(timer); }
    assert.equal(reads, 2);
    assert.equal(claims.length, 2);
    assert.equal(claims.filter(x => x === true).length, 1);
    assert.equal(claims.filter(x => x === false).length, 1);
    assert.deepEqual(requests, [{ method: 'POST', url: '/claim-test' }]);
    const persisted = await dbA.workflowExecution.findUniqueOrThrow({ where: { id: execution.id }, include: { steps: { orderBy: { sequence: 'asc' } } } });
    assert.equal(persisted.status, 'COMPLETED', persisted.error ?? 'Execution did not complete');
    assert.ok(persisted.startedAt && persisted.finishedAt);
    assert.equal(persisted.error, null);
    assert.deepEqual(persisted.steps.map(step => step.status), ['SUCCESS', 'SUCCESS', 'SUCCESS']);
    assert.equal(persisted.steps[1].statusCode, 200);
    assert.equal(persisted.steps[1].retryAttempts?.length, 1);
    assert.equal(persisted.steps[1].retryAttempts[0].outcome, 'success');
    // Redelivery after completion must leave all persisted data and HTTP count unchanged.
    await new ExecutionEngine(new PrismaExecutionStore(dbB), (url, init) => fetch(url, init)).run(execution.id);
    assert.equal(requests.length, 1);
    assert.deepEqual(await dbA.workflowExecution.findUniqueOrThrow({ where: { id: execution.id }, include: { steps: { orderBy: { sequence: 'asc' } } } }), persisted);
    console.log('PostgreSQL claim: 2 PENDING snapshots, 1 acquired, 1 denied, 1 POST, 3 successful steps; terminal redelivery unchanged.');
  } finally {
    try {
      if (server.listening) {
        const closed = new Promise((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
        server.closeAllConnections();
        await closed;
      }
    } finally {
      try {
        if (created) {
          const removed = await dbA.workspace.deleteMany({ where: { id: workspaceId, slug: workspaceId } });
          assert.equal(removed.count, 1);
          assert.equal(await dbA.workflowExecution.count({ where: { workspaceId } }), 0);
          console.log('Synthetic workspace and cascading execution rows removed.');
        }
      } finally {
        const closed = await Promise.allSettled([dbA.$disconnect(), dbB.$disconnect()]);
        for (const result of closed) if (result.status === 'rejected') throw result.reason;
      }
    }
  }
});
