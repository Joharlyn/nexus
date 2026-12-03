const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeConditionConfig, getConditionReferences, isConditionScalar, ConditionConfigError } = require('../dist/condition-config.js');
const literal = value => ({ kind: 'literal', value });
const reference = value => ({ kind: 'reference', value });
const config = (left = literal(1), operator = 'eq', right = literal(1)) => ({ left, operator, right });

test('condition contract accepts all six V1 operators', () => {
  for (const op of ['eq','neq','gt','gte','lt','lte']) assert.deepEqual(normalizeConditionConfig(config(literal(1), op, literal(2))), config(literal(1), op, literal(2)));
});
test('condition contract preserves JSON scalar literal types including falsy values', () => {
  for (const value of [null, false, true, 0, -1.25, '', '0', 'true']) assert.deepEqual(normalizeConditionConfig(config(literal(value))).left, literal(value));
});
test('condition contract keeps reference-like literal strings uninterpreted', () => {
  const value = '{{nodes.a.output.body.id}}';
  assert.deepEqual(normalizeConditionConfig(config(literal(value))).left, literal(value));
  assert.deepEqual(getConditionReferences(config(literal(value))), []);
});
test('condition contract accepts exact references and extracts both operand dependencies', () => {
  const c = config(reference('{{nodes.httpRequest-abc.output.body.stock}}'), 'gt', reference('{{ nodes.other.output.body.products[0]["min stock"] }}'));
  assert.deepEqual(normalizeConditionConfig(c), c);
  assert.deepEqual(getConditionReferences(c), [
    { field: 'left', reference: { nodeId: 'httpRequest-abc', path: ['body','stock'] } },
    { field: 'right', reference: { nodeId: 'other', path: ['body','products',0,'min stock'] } },
  ]);
});
test('condition contract accepts a reference to the entire output for later runtime type validation', () => {
  assert.deepEqual(getConditionReferences(config(reference('{{nodes.a.output}}'))), [{field:'left',reference:{nodeId:'a',path:[]}}]);
});
test('condition contract rejects mixed templates, multiple references and escaped openers', () => {
  for (const value of ['prefix {{nodes.a.output}}', '{{nodes.a.output}} ', '{{nodes.a.output}}{{nodes.b.output}}', '\\{{nodes.a.output}}', 'plain', '']) assert.throws(() => normalizeConditionConfig(config(reference(value))), /exactly one/);
});
test('condition contract rejects malformed references and arbitrary expressions', () => {
  for (const value of ['{{nodes.a.output', '{{nodes.a.output.body()}}', '{{process.env}}', '{{nodes.a.output + 1}}', '{{nodes.a.output.__proto__}}', '{{nodes.a.output[-1]}}']) assert.throws(() => normalizeConditionConfig(config(reference(value))), ConditionConfigError);
});
test('condition contract rejects unsupported operators and operand kinds', () => {
  for (const op of ['==','===','contains','and',null,1]) assert.throws(() => normalizeConditionConfig(config(literal(1), op)), /operator/);
  assert.throws(() => normalizeConditionConfig(config({kind:'expression',value:'1+1'})), /kind/);
});
test('condition contract rejects nonscalar and nonfinite literals', () => {
  for (const value of [undefined, {}, [], NaN, Infinity, -Infinity, 1n, () => 1]) {
    assert.equal(isConditionScalar(value), false);
    assert.throws(() => normalizeConditionConfig(config(literal(value))), /JSON scalar/);
  }
});
test('condition contract rejects nonnumeric literals for ordering operators', () => {
  for (const op of ['gt','gte','lt','lte']) for (const value of ['84',null,false, true]) {
    assert.throws(() => normalizeConditionConfig(config(literal(value), op, literal(0))), /left.value must be numeric/);
    assert.throws(() => normalizeConditionConfig(config(literal(0), op, literal(value))), /right.value must be numeric/);
  }
});
test('condition contract defers the types of referenced values to runtime', () => {
  const c = config(reference('{{nodes.a.output.body.stock}}'), 'gte', literal(0));
  assert.deepEqual(normalizeConditionConfig(c), c);
});
test('condition contract rejects missing unknown or inherited configuration fields', () => {
  for (const value of [null, [], {}, {left:literal(1),operator:'eq'}, {...config(), extra:true}, Object.create(config())]) assert.throws(() => normalizeConditionConfig(value), ConditionConfigError);
  assert.throws(() => normalizeConditionConfig(config({kind:'literal',value:1,extra:true})), /unsupported field/);
  assert.throws(() => normalizeConditionConfig(config(Object.create(literal(1)))), /plain object/);
  assert.throws(() => normalizeConditionConfig(JSON.parse('{"left":{"kind":"literal","value":1},"operator":"eq","right":{"kind":"literal","value":1},"__proto__":{}}')), /unsupported field/);
});
test('condition contract enforces bounded literal and reference lengths', () => {
  assert.doesNotThrow(() => normalizeConditionConfig(config(literal('a'.repeat(4096)))));
  assert.throws(() => normalizeConditionConfig(config(literal('a'.repeat(4097)))), /limit/);
  assert.throws(() => normalizeConditionConfig(config(reference('{{'+ 'a'.repeat(1025)+'}}'))), /at most/);
});
test('condition contract normalizes without mutating or sharing input operands', () => {
  const c = config(literal(1), 'eq', literal(false));
  Object.freeze(c.left); Object.freeze(c.right); Object.freeze(c);
  const normalized = normalizeConditionConfig(c);
  assert.deepEqual(normalized,c);
  assert.notEqual(normalized,c);
  assert.notEqual(normalized.left,c.left);
  assert.notEqual(normalized.right,c.right);
});
