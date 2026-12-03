'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { gzipSync } = require('node:zlib');
const { once } = require('node:events');
const { createSecureHttpTransport } = require('../dist/secure-http-transport.js');
const { readOutboundPolicy, OutboundPolicyError } = require('../dist/outbound-network-policy.js');
const { ExecutionEngine } = require('../../../packages/execution-engine/dist/execution-engine.js');
const base = 'http://127.0.0.1:4100';
const policy = readOutboundPolicy('production', undefined);
const mockPolicy = readOutboundPolicy('test', 'true');
const init = (extra = {}) => ({ method: 'GET', redirect: 'error', signal: AbortSignal.timeout(5000), ...extra });
const received = [];
let server;
let slowClosed;
before(async () => {
  server = createServer((req, res) => {
    received.push({ path: req.url, method: req.method, host: req.headers.host });
    if (req.url === '/redirect') { res.writeHead(302, { Location: base + '/target' }); res.end(); return; }
    if (req.url === '/slow') {
      res.once('close', () => slowClosed?.());
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.write('{"pending":');
      return; // deliberately no end; client must cancel
    }
    if (req.url === '/gzip') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip' });
      res.end(gzipSync(JSON.stringify({ ok: true }))); return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
  });
  // Fail on port conflict; never stop any preexisting process.
  server.listen(4100, '127.0.0.1');
  await once(server, 'listening');
});
after(async () => {
  if (server?.listening) {
    server.closeAllConnections();
    await new Promise((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
  }
});
function engineFixture(transport, url) {
  const nodes = [{ id: 'start', type: 'start' }, { id: 'http', type: 'httpRequest', data: {} }, { id: 'end', type: 'end' }];
  const definition = { nodes, edges: [{ source: 'start', target: 'http' }, { source: 'http', target: 'end' }] };
  const steps = nodes.map((n, i) => ({ id: n.id, nodeId: n.id, nodeType: n.type, nodeLabel: n.id, sequence: i + 1,
    method: i === 1 ? 'GET' : null, url: i === 1 ? url : null }));
  const events = [];
  const store = { findExecution: async () => ({ id: 'run', status: 'PENDING', definition, steps }), tryClaimExecution: async () => true };
  for (const method of ['markStepRunning','markStepRequestUrl','markStepSucceeded','markStepFailed','markStepSkipped','markPendingStepsSkipped','markExecutionCompleted','markExecutionFailed']) {
    store[method] = async (...args) => { events.push([method, ...args]); };
  }
  return { engine: new ExecutionEngine(store, transport), events };
}
test('real engine denies loopback by default, exact test opt-in makes one HTTP request', { timeout: 10000 }, async () => {
  const start = received.length;
  const denied = engineFixture(createSecureHttpTransport(policy), base + '/engine');
  await denied.engine.run('run');
  assert.ok(denied.events.some(e => e[0] === 'markExecutionFailed'));
  assert.ok(denied.events.some(e => e[0] === 'markStepFailed' && e[1] === 'http'));
  assert.equal(received.length, start);
  const allowed = engineFixture(createSecureHttpTransport(mockPolicy), base + '/engine');
  await allowed.engine.run('run');
  assert.ok(allowed.events.some(e => e[0] === 'markExecutionCompleted'));
  assert.equal(allowed.events.filter(e => e[0] === 'markStepSucceeded').length, 3);
  assert.deepEqual(received.slice(start), [{ path: '/engine', method: 'GET', host: '127.0.0.1:4100' }]);
  console.log('Real engine: default policy FAILED without request; explicit test mock COMPLETED, one GET.');
});
test('private DNS answer, local alias and forbidden flag do not reach the actual local server', { timeout: 10000 }, async () => {
  const start = received.length;
  let resolutions = 0;
  const transport = createSecureHttpTransport(mockPolicy, async () => { resolutions++; return [{ address: '127.0.0.1', family: 4 }]; });
  await assert.rejects(transport('http://nexus-fixture.example.com:4100/denied', init()), OutboundPolicyError);
  assert.equal(resolutions, 1);
  await assert.rejects(transport('http://localhost:4100/denied', init()), OutboundPolicyError);
  assert.equal(resolutions, 1);
  assert.throws(() => readOutboundPolicy('production', 'true'), /Invalid outbound local mock configuration/);
  assert.equal(received.length, start);
  console.log('Private resolver answer and local alias rejected before socket request; production flag rejected.');
});
test('real redirect is not followed and compressed JSON remains readable', { timeout: 10000 }, async () => {
  const start = received.length;
  const transport = createSecureHttpTransport(mockPolicy);
  await assert.rejects(transport(base + '/redirect', init()), OutboundPolicyError);
  const result = await transport(base + '/gzip', init());
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), { ok: true });
  assert.deepEqual(received.slice(start).map(r => r.path), ['/redirect', '/gzip']);
  console.log('Real redirect target not contacted; gzip JSON decoded.');
});
test('abort while reading actual HTTP response closes the unfinished connection', { timeout: 10000 }, async () => {
  const controller = new AbortController();
  let timer;
  const closed = new Promise(resolve => { slowClosed = resolve; });
  try {
    const response = await createSecureHttpTransport(mockPolicy)(base + '/slow', init({ signal: controller.signal }));
    const reading = response.text();
    controller.abort(new Error('synthetic test cancellation'));
    await assert.rejects(reading);
    await Promise.race([closed, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('HTTP connection did not close')), 3000); })]);
    console.log('Abort during body read rejected consumption and closed server connection.');
  } finally { clearTimeout(timer); controller.abort(); slowClosed = undefined; }
});
