const test = require('node:test');
const assert = require('node:assert/strict');
const { ExecutionContext, ExecutionContextError } = require('../dist/execution-context.js');

const graph = () => ({
  nodes: ['start', 'a', 'b', 'join', 'end'].map(id => ({ id })),
  edges: [['start','a'], ['start','b'], ['a','join'], ['b','join'], ['join','end']].map(([source,target]) => ({source,target})),
});
const context = () => new ExecutionContext(graph());

test('stores and reads successful outputs from direct ancestors', () => {
  const ctx = context();
  const output = { body: { id: 1001, active: true }, statusCode: 200 };
  ctx.recordOutput('a', output);
  assert.deepEqual(ctx.getOutputFor('join', 'a'), output);
});
test('allows transitive ancestors', () => {
  const ctx = context();
  ctx.recordOutput('a', [1,2,3]);
  assert.deepEqual(ctx.getOutputFor('end', 'a'), [1,2,3]);
});
test('rejects unrelated branches even when output is available', () => {
  const ctx = context();
  ctx.recordOutput('a', 1);
  assert.throws(() => ctx.getOutputFor('b', 'a'), /not an ancestor/);
});
test('rejects self and downstream references', () => {
  const ctx = context();
  ctx.recordOutput('a', 1);
  ctx.recordOutput('end', 2);
  assert.throws(() => ctx.getOutputFor('a', 'a'), /not an ancestor/);
  assert.throws(() => ctx.getOutputFor('a', 'end'), /not an ancestor/);
});
test('rejects unavailable ancestor outputs', () => {
  const ctx = context();
  assert.equal(ctx.hasOutput('a'), false);
  assert.throws(() => ctx.getOutputFor('join', 'a'), /not available/);
});
test('distinguishes null and other falsy outputs from missing outputs', () => {
  for (const value of [null, false, 0, '']) {
    const ctx = context();
    ctx.recordOutput('a', value);
    assert.equal(ctx.hasOutput('a'), true);
    assert.equal(ctx.getOutputFor('end', 'a'), value);
  }
});
test('isolates outputs between independent executions', () => {
  const a = context(); const b = context();
  a.recordOutput('a', 10); b.recordOutput('a', 20);
  assert.equal(a.getOutputFor('end','a'), 10);
  assert.equal(b.getOutputFor('end','a'), 20);
});
test('protects stored outputs from mutation on write and read', () => {
  const ctx = context(); const original = { body: { values: [1] } };
  ctx.recordOutput('a', original);
  original.body.values.push(2);
  ctx.getOutputFor('end','a').body.values.push(3);
  ctx.getRecordedOutput('a').body.values.push(4);
  ctx.buildStepInput('join').sourceOutputs.a.body.values.push(5);
  assert.deepEqual(ctx.getRecordedOutput('a'), { body: { values: [1] } });
});
test('rejects repeated writes and keeps the first output', () => {
  const ctx = context(); ctx.recordOutput('a', 1);
  assert.throws(() => ctx.recordOutput('a', 2), /already been recorded/);
  assert.equal(ctx.getRecordedOutput('a'), 1);
});
test('builds legacy inputs from immediate predecessors only', () => {
  const ctx = context();
  ctx.recordOutput('start', true); ctx.recordOutput('a', { id: 1 }); ctx.recordOutput('b', null);
  assert.deepEqual(ctx.buildStepInput('join'), { sourceOutputs: { a: { id: 1 }, b: null } });
  assert.deepEqual(ctx.buildStepInput('start'), { sourceOutputs: {} });
  assert.deepEqual(ctx.buildStepInput('end'), { sourceOutputs: {} });
});
test('rejects unknown node IDs in the context and references', () => {
  const ctx = context();
  for (const fn of [() => ctx.recordOutput('x', 1), () => ctx.getOutputFor('x','a'), () => ctx.getOutputFor('a','x'), () => ctx.buildStepInput('x'), () => ctx.hasOutput('x'), () => ctx.getRecordedOutput('x')]) assert.throws(fn, ExecutionContextError);
});
test('rejects malformed graphs including duplicate IDs, missing endpoints and cycles', () => {
  for (const invalid of [
    {nodes:[{id:'a'},{id:'a'}],edges:[]},
    {nodes:[{id:' '}],edges:[]},
    {nodes:[{id:'a'}],edges:[{source:'a',target:'x'}]},
    {nodes:[{id:'a'}],edges:[{source:'x',target:'a'}]},
    {nodes:[{id:'a'}],edges:[{source:'a',target:'a'}]},
    {nodes:[{id:'a'},{id:'b'}],edges:[{source:'a',target:'b'},{source:'b',target:'a'}]},
  ]) assert.throws(() => new ExecutionContext(invalid), ExecutionContextError);
});
test('copies graph adjacency and handles repeated edges without changing dependencies', () => {
  const g = graph(); g.edges.push({source:'a',target:'join'});
  const ctx = new ExecutionContext(g); g.edges.length = 0;
  ctx.recordOutput('a', 1);
  assert.equal(ctx.isAncestor('a','end'), true);
  assert.deepEqual(ctx.buildStepInput('join'), {sourceOutputs:{a:1}});
});
test('node IDs cannot mutate the prototype of generated input objects', () => {
  const ctx = new ExecutionContext({ nodes:[{id:'__proto__'},{id:'end'}], edges:[{source:'__proto__',target:'end'}] });
  ctx.recordOutput('__proto__', { polluted: true });
  const input = ctx.buildStepInput('end').sourceOutputs;
  assert.equal(Object.getPrototypeOf(input), Object.prototype);
  assert.equal(Object.hasOwn(input, '__proto__'), true);
  assert.deepEqual(input.__proto__, { polluted: true });
});
