const test = require('node:test');
const assert = require('node:assert/strict');
const { ExecutionEngine } = require('../dist/execution-engine.js');

function fixture(method = 'GET', config, url = 'https://example.com/items') {
  const definition = { nodes: [
    { id: 'start', type: 'start' },
    { id: 'http', type: 'httpRequest', data: config === undefined ? {} : { requestConfig: config } },
    { id: 'end', type: 'end' },
  ], edges: [{ source: 'start', target: 'http' }, { source: 'http', target: 'end' }] };
  const events = [];
  const steps = definition.nodes.map((node, i) => ({ id: node.id, nodeId: node.id, nodeType: node.type,
    nodeLabel: node.id, sequence: i + 1, method: i === 1 ? method : null, url: i === 1 ? url : null }));
  const store = {
    findExecution: async () => ({ id: 'run', status: 'PENDING', definition, steps }),
    tryClaimExecution: async (...args) => { events.push(['running', ...args]); return true; },
    markStepRunning: async (...args) => events.push(['stepRunning', ...args]),
    markStepSucceeded: async (...args) => events.push(['success', ...args]),
    markStepFailed: async (...args) => events.push(['failed', ...args]),
    markPendingStepsSkipped: async (...args) => events.push(['skipped', ...args]),
    markExecutionCompleted: async (...args) => events.push(['completed', ...args]),
    markExecutionFailed: async (...args) => events.push(['executionFailed', ...args]),
  };
  return { engine: new ExecutionEngine(store, (url, init) => fetch(url, init)), events, store };
}
const jsonResponse = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const event = (events, type, id) => events.find(e => e[0] === type && (id === undefined || e[1] === id));

test('worker sends configured headers, JSON body and resolved URL from snapshot', async t => {
  const { engine, events } = fixture('POST', { headers: [{ key: 'X-Nexus', value: 'demo' }], body: { title: 'test' }, timeoutMs: 2000 }, 'https://example.com/items?tag=a');
  const mock = t.mock.method(globalThis, 'fetch', async () => jsonResponse({ id: 1 }, 201));
  await engine.run('run');
  assert.equal(mock.mock.callCount(), 1);
  const [url, init] = mock.mock.calls[0].arguments;
  assert.equal(url, 'https://example.com/items?tag=a');
  assert.equal(init.method, 'POST');
  assert.equal(init.headers.get('x-nexus'), 'demo');
  assert.equal(init.body, '{"title":"test"}');
  assert.equal(event(events, 'success', 'http')[2].statusCode, 201);
  assert.ok(event(events, 'completed'));
});
test('legacy workflow continues to execute GET', async t => {
  const { engine, events } = fixture();
  const mock = t.mock.method(globalThis, 'fetch', async () => jsonResponse({ ok: true }));
  await engine.run('run');
  assert.equal(mock.mock.calls[0].arguments[1].body, undefined);
  assert.ok(event(events, 'completed'));
});
test('HTTP errors keep status and response and skip subsequent steps', async t => {
  const { engine, events } = fixture();
  t.mock.method(globalThis, 'fetch', async () => jsonResponse({ message: 'missing' }, 404));
  await engine.run('run');
  const failure = event(events, 'failed', 'http')[2];
  assert.equal(failure.statusCode, 404);
  assert.deepEqual(failure.output.body, { message: 'missing' });
  assert.ok(event(events, 'skipped'));
  assert.ok(event(events, 'executionFailed'));
  assert.equal(event(events, 'success', 'end'), undefined);
});
test('invalid GET body fails before fetch', async t => {
  const { engine, events } = fixture('GET', { body: null });
  const mock = t.mock.method(globalThis, 'fetch', async () => jsonResponse({}));
  await engine.run('run');
  assert.equal(mock.mock.callCount(), 0);
  assert.match(event(events, 'failed', 'http')[2].error, /HTTP request configuration or data reference is invalid/);
  assert.ok(event(events, 'executionFailed'));
});
test('configured timeout aborts a pending HTTP request', async t => {
  const { engine, events } = fixture('GET', { timeoutMs: 1000 });
  t.mock.method(globalThis, 'fetch', async (_url, init) => new Promise((resolve, reject) => {
    init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true });
  }));
  await engine.run('run');
  assert.match(event(events, 'failed', 'http')[2].error, /1000 ms/);
  assert.ok(event(events, 'executionFailed'));
});
test('timeout also applies while reading a JSON response body', async t => {
  const { engine, events } = fixture('GET', { timeoutMs: 1000 });
  t.mock.method(globalThis, 'fetch', async (_url, init) => ({
    ok: true, status: 200, statusText: 'OK', headers: new Headers({ 'content-type': 'application/json' }),
    json: () => new Promise((resolve, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true })),
  }));
  await engine.run('run');
  assert.match(event(events, 'failed', 'http')[2].error, /1000 ms/);
  assert.equal(event(events, 'completed'), undefined);
});
test('explicit JSON null is transmitted as a body', async t => {
  const { engine, events } = fixture('POST', { body: null });
  const mock = t.mock.method(globalThis, 'fetch', async () => jsonResponse(null));
  await engine.run('run');
  assert.equal(mock.mock.calls[0].arguments[1].body, 'null');
  assert.ok(event(events, 'completed'));
});

test('execution engine requires explicit HTTP transport', () => {
  assert.throws(() => new ExecutionEngine({}), /explicit HTTP transport/);
});

const secretMarker = 'SYNTHETIC_DIAGNOSTIC_SECRET';
function assertSafeFailure(events, message) {
  assert.equal(event(events,'failed','http')[2].error,message);
  assert.equal(event(events,'executionFailed')[2],message);
  assert.ok(!JSON.stringify(events).includes(secretMarker));
  assert.ok(event(events,'skipped'));
}
test('raw transport exception and cause are never persisted', async t => {
  const {engine,events}=fixture();
  t.mock.method(globalThis,'fetch',async()=>{throw new Error(secretMarker,{cause:new Error(secretMarker)});});
  await engine.run('run');
  assertSafeFailure(events,'HTTP transport failed.');
});
test('remote failure reason phrase is discarded but status and functional body remain', async t => {
  const {engine,events}=fixture();
  t.mock.method(globalThis,'fetch',async()=>new Response(JSON.stringify({detail:'not found'}),{status:404,statusText:secretMarker,headers:{'content-type':'application/json'}}));
  await engine.run('run');
  assertSafeFailure(events,'HTTP request failed with status 404.');
  const failure=event(events,'failed','http')[2];
  assert.equal(failure.statusCode,404);assert.equal(failure.output.statusText,'');assert.deepEqual(failure.output.body,{detail:'not found'});
});
test('unexpected store exception at step boundary cannot expose its message or output', async t => {
  const {engine,events,store}=fixture();
  const {StepExecutionError}=require('../dist/execution-engine.js');
  const original=store.markStepSucceeded;
  store.markStepSucceeded=async(id,update)=>{if(id==='http')throw new StepExecutionError(secretMarker,500,{private:secretMarker});return original(id,update);};
  t.mock.method(globalThis,'fetch',async()=>jsonResponse({ok:true}));
  await engine.run('run');assertSafeFailure(events,'Workflow execution failed.');
  assert.equal(event(events,'failed','http')[2].statusCode,null);assert.equal(event(events,'failed','http')[2].output,undefined);
});
test('unexpected store exception outside step boundary produces a static workflow error', async () => {
  const {engine,events,store}=fixture();
  store.markStepRunning=async()=>{throw new Error(secretMarker);};
  await engine.run('run');assert.equal(event(events,'executionFailed')[2],'Workflow execution failed.');assert.ok(!JSON.stringify(events).includes(secretMarker));assert.ok(event(events,'skipped'));
});
