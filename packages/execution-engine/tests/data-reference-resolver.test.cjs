const test = require('node:test');
const assert = require('node:assert/strict');
const { ExecutionContext } = require('../dist/execution-context.js');
const { DataReferenceResolver, DataReferenceResolutionError } = require('../dist/data-reference-resolver.js');
const { DataReferenceError, parseDataReference } = require('../dist/data-reference.js');

const fixture = (output = { body: { id: 1001, active: false, name: 'Test Customer', zero: 0, empty: '', nullable: null, products: [{ id: 7, '0': 'numeric key' }], 'a.b': 'quoted', template: '{{nodes.b.output}}' }, statusCode: 200 }) => {
  const context = new ExecutionContext({
    nodes: ['start', 'a', 'b', 'join', 'end'].map(id => ({id})),
    edges: [['start','a'],['start','b'],['a','join'],['b','join'],['join','end']].map(([source,target]) => ({source,target})),
  });
  context.recordOutput('a', output);
  return { context, resolver: new DataReferenceResolver(context) };
};
const tpl = path => `{{nodes.a.output${path}}}`;

test('resolver reads nested JSON values from direct ancestors', () => {
  const {resolver} = fixture();
  assert.equal(resolver.resolveReference('join', parseDataReference('nodes.a.output.body.id')), 1001);
});
test('resolver reads outputs from transitive ancestors', () => {
  assert.equal(fixture().resolver.resolveTemplate('end', tpl('.statusCode')), 200);
});
test('exact references preserve all JSON scalar types', () => {
  const {resolver} = fixture();
  for (const [key,expected] of Object.entries({id:1001,active:false,zero:0,empty:'',nullable:null,name:'Test Customer'})) {
    assert.equal(resolver.resolveTemplate('join',tpl('.body.'+key)),expected);
  }
});
test('exact references preserve whole outputs, objects and arrays', () => {
  const {context,resolver} = fixture();
  assert.deepEqual(resolver.resolveTemplate('join',tpl('')), context.getRecordedOutput('a'));
  assert.deepEqual(resolver.resolveTemplate('join',tpl('.body.products')), [{id:7,'0':'numeric key'}]);
  assert.deepEqual(resolver.resolveTemplate('join',tpl('.body.products[0]')), {id:7,'0':'numeric key'});
});
test('quoted property names and numeric object keys resolve correctly', () => {
  const {resolver}=fixture();
  assert.equal(resolver.resolveTemplate('join',tpl('.body["a.b"]')),'quoted');
  assert.equal(resolver.resolveTemplate('join',tpl('.body.products[0]["0"]')),'numeric key');
});
test('mixed templates concatenate scalar values and preserve whitespace', () => {
  const {resolver}=fixture();
  assert.equal(resolver.resolveTemplate('join',` ID=${tpl('.body.id')}; active=${tpl('.body.active')} `),' ID=1001; active=false ');
});
test('text resolution converts exact numeric and boolean references', () => {
  const {resolver}=fixture();
  assert.equal(resolver.resolveText('join',tpl('.body.zero')),'0');
  assert.equal(resolver.resolveText('join',tpl('.body.active')),'false');
  assert.equal(resolver.resolveText('join',tpl('.body.empty')),'');
});
test('mixed and text-only templates reject null, arrays and objects', () => {
  const {resolver}=fixture();
  for (const path of ['.body.nullable','.body.products','.body']) {
    assert.throws(()=>resolver.resolveTemplate('join','value='+tpl(path)),DataReferenceResolutionError);
    assert.throws(()=>resolver.resolveText('join',tpl(path)),DataReferenceResolutionError);
  }
});
test('literal text and escaped openers are preserved', () => {
  const {resolver}=fixture();
  for (const value of ['', '  text }} ', '0']) assert.equal(resolver.resolveTemplate('join',value),value);
  assert.equal(resolver.resolveTemplate('join','\\'+tpl('.body.id')),tpl('.body.id'));
});
test('resolved strings are not recursively interpreted as expressions', () => {
  assert.equal(fixture().resolver.resolveTemplate('join',tpl('.body.template')),'{{nodes.b.output}}');
});
test('missing properties, indexes and traversal through primitives fail explicitly', () => {
  const {resolver}=fixture();
  for (const path of ['.body.missing','.body.products[9]','.body.id.x','.body.nullable.x','.body.name[0]']) assert.throws(()=>resolver.resolveTemplate('join',tpl(path)),DataReferenceResolutionError);
});
test('array indexes and object keys remain distinct', () => {
  const {resolver}=fixture();
  for (const path of ['.body.products["0"]','.body.products.length','.body.products[0][0]']) assert.throws(()=>resolver.resolveTemplate('join',tpl(path)),DataReferenceResolutionError);
});
test('inherited properties cannot be resolved', () => {
  const {resolver}=fixture();
  assert.throws(()=>resolver.resolveTemplate('join',tpl('.body.toString')),DataReferenceResolutionError);
  assert.throws(()=>resolver.resolveTemplate('join',tpl('.body.hasOwnProperty')),DataReferenceResolutionError);
});
test('reserved keys cannot bypass the parser through a parsed reference', () => {
  const {resolver}=fixture(JSON.parse('{"__proto__":1,"constructor":2,"prototype":3}'));
  for (const key of ['__proto__','constructor','prototype']) {
    assert.throws(()=>resolver.resolveReference('join',{nodeId:'a',path:[key]}),DataReferenceResolutionError);
    assert.throws(()=>resolver.resolveTemplate('join',tpl(`["${key}"]`)),DataReferenceError);
  }
});
test('invalid parsed paths are rejected defensively', () => {
  const {resolver}=fixture();
  for (const path of [[-1],[1.5],[4294967295],[true],Array(33).fill('x')]) assert.throws(()=>resolver.resolveReference('join',{nodeId:'a',path}),DataReferenceResolutionError);
});
test('unrelated, self and downstream references are rejected', () => {
  const {resolver}=fixture();
  for (const consumer of ['start','a','b']) assert.throws(()=>resolver.resolveTemplate(consumer,tpl('')), /not an ancestor/);
});
test('unavailable and unknown outputs are rejected', () => {
  const {resolver}=fixture();
  assert.throws(()=>resolver.resolveTemplate('join','{{nodes.b.output}}'),/not available/);
  assert.throws(()=>resolver.resolveTemplate('join','{{nodes.missing.output}}'),/Unknown/);
});
test('resolved objects remain isolated from stored context data', () => {
  const {resolver}=fixture();
  resolver.resolveTemplate('join',tpl('.body.products'))[0].id=99;
  assert.equal(resolver.resolveTemplate('join',tpl('.body.products[0].id')),7);
});
test('resolver instances never share outputs across executions', () => {
  assert.equal(fixture(0).resolver.resolveTemplate('join',tpl('')),0);
  assert.equal(fixture(null).resolver.resolveTemplate('join',tpl('')),null);
});
test('invalid syntax is rejected before resolving any data', () => {
  const {resolver}=fixture();
  for (const value of ['{{process.env}}','{{nodes.a.output.body()}}','{{nodes.a.output']) assert.throws(()=>resolver.resolveTemplate('join',value),DataReferenceError);
});
