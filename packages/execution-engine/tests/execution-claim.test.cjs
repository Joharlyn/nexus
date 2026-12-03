const test = require('node:test');
const assert = require('node:assert/strict');
const { ExecutionEngine, ExecutionNotFoundError } = require('../dist/execution-engine.js');

function fixture(status = 'PENDING') {
  const nodes = ['start', 'httpRequest', 'end'].map(type => ({ id: type, type, data: {} }));
  const definition = { nodes, edges: [{ source: 'start', target: 'httpRequest' }, { source: 'httpRequest', target: 'end' }] };
  const steps = nodes.map((node, i) => ({ id: node.id, nodeId: node.id, nodeType: node.type, nodeLabel: node.id, sequence: i + 1,
    method: i === 1 ? 'POST' : null, url: i === 1 ? 'https://example.test/items' : null }));
  const events = [];
  const state = { status };
  const store = {
    findExecution: async () => ({ id: 'run', status: state.status, definition, steps }),
    tryClaimExecution: async (id, startedAt) => {
      events.push(['claim', id, startedAt]);
      if (state.status !== 'PENDING') return false;
      state.status = 'RUNNING'; return true;
    },
  };
  for (const method of ['markStepRunning', 'markStepRequestUrl', 'markStepSucceeded', 'markStepFailed', 'markStepSkipped', 'markPendingStepsSkipped', 'markExecutionCompleted', 'markExecutionFailed']) {
    store[method] = async (...args) => { events.push([method, ...args]); };
  }
  return { store, state, events, engine: new ExecutionEngine(store, (url, init) => fetch(url, init)) };
}
const mockFetch = t => t.mock.method(globalThis, 'fetch', async () => new Response('{"ok":true}', { status: 200, headers: { 'content-type': 'application/json' } }));

test('two deliveries reading PENDING concurrently produce only one external POST', async t => {
  const f = fixture(); const fetch = mockFetch(t);
  let reads = 0, release;
  const barrier = new Promise(resolve => { release = resolve; });
  const read = f.store.findExecution;
  f.store.findExecution = async () => {
    const snapshot = await read(); assert.equal(snapshot.status, 'PENDING');
    if (++reads === 2) release();
    await barrier; return snapshot;
  };
  await Promise.all([f.engine.run('run'), new ExecutionEngine(f.store, (url, init) => fetch(url, init)).run('run')]);
  assert.equal(reads, 2);
  assert.equal(f.events.filter(e => e[0] === 'claim').length, 2);
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(fetch.mock.calls[0].arguments[1].method, 'POST');
  assert.equal(f.events.filter(e => e[0] === 'markStepRunning').length, 3);
  assert.equal(f.events.filter(e => e[0] === 'markExecutionCompleted').length, 1);
  assert.equal(f.events.filter(e => e[0] === 'markExecutionFailed').length, 0);
});

test('lost claim causes no step, HTTP or terminal writes', async t => {
  const f = fixture(); const fetch = mockFetch(t);
  f.store.tryClaimExecution = async () => false;
  await f.engine.run('run');
  assert.equal(fetch.mock.callCount(), 0); assert.deepEqual(f.events, []);
});

test('claim database error propagates before any side effect or terminal update', async t => {
  const f = fixture(); const fetch = mockFetch(t);
  const error = new Error('synthetic database outage');
  f.store.tryClaimExecution = async () => { throw error; };
  await assert.rejects(f.engine.run('run'), error);
  assert.equal(fetch.mock.callCount(), 0); assert.deepEqual(f.events, []);
});

test('invalid store result fails closed before processing', async t => {
  const f = fixture(); const fetch = mockFetch(t);
  f.store.tryClaimExecution = async () => undefined;
  await assert.rejects(f.engine.run('run'), /invalid result/);
  assert.equal(fetch.mock.callCount(), 0); assert.deepEqual(f.events, []);
});

test('RUNNING and terminal deliveries never claim or issue requests', async t => {
  const fetch = mockFetch(t);
  for (const status of ['RUNNING', 'COMPLETED', 'FAILED']) {
    const f = fixture(status); await f.engine.run('run'); assert.deepEqual(f.events, []);
  }
  assert.equal(fetch.mock.callCount(), 0);
});

test('missing execution remains an explicit error without attempting ownership', async t => {
  const f = fixture(); const fetch = mockFetch(t);
  f.store.findExecution = async () => null;
  await assert.rejects(f.engine.run('run'), ExecutionNotFoundError);
  assert.equal(fetch.mock.callCount(), 0); assert.deepEqual(f.events, []);
});
