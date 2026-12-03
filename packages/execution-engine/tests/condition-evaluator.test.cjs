const test = require('node:test');
const assert = require('node:assert/strict');
const { evaluateCondition, ConditionEvaluationError } = require('../dist/condition-evaluator.js');
const { ConditionConfigError } = require('../dist/condition-config.js');
const { ExecutionContext } = require('../dist/execution-context.js');
const { DataReferenceResolver } = require('../dist/data-reference-resolver.js');
const lit = value => ({ kind: 'literal', value });
const ref = (id, path = '') => ({ kind: 'reference', value: `{{nodes.${id}.output${path}}}` });
const config = (left, operator, right) => ({ left, operator, right });
function fixture() {
  const context = new ExecutionContext({
    nodes: ['start','a','b','condition','end','other'].map(id => ({ id })),
    edges: [['start','a'],['a','b'],['b','condition'],['condition','end'],['start','other']].map(([source,target]) => ({source,target})),
  });
  context.recordOutput('a', { body: { stock:84, zero:0, active:false, empty:'', nullable:null, title:'Cucumber', numericString:'84', items:[1], template:'{{nodes.b.output}}' } });
  context.recordOutput('b', { body: { stock:10 } });
  context.recordOutput('other', 84);
  const resolver = new DataReferenceResolver(context);
  return { context, run: (left, op, right) => evaluateCondition(config(left,op,right),'condition',resolver), resolver };
}
test('condition evaluates all four numeric ordering operators including boundaries', () => {
  const {run} = fixture();
  for (const [op,a,b,expected] of [['gt',2,1,true],['gt',1,1,false],['gte',1,1,true],['gte',0,1,false],['lt',-1,0,true],['lt',1,1,false],['lte',1,1,true],['lte',2,1,false]]) {
    assert.deepEqual(run(lit(a),op,lit(b)),{result:expected,branch:expected?'true':'false',operator:op});
  }
});
test('condition equality and inequality use strict scalar comparison', () => {
  const {run} = fixture();
  for (const [a,b,expected] of [[84,84,true],[84,'84',false],[false,0,false],[null,null,true],['','',true],['A','a',false],[true,true,true],[false,false,true],[null,false,false],[-0,0,true]]) {
    assert.equal(run(lit(a),'eq',lit(b)).result,expected);
    assert.equal(run(lit(a),'neq',lit(b)).result,!expected);
  }
});
test('condition reads a direct ancestor output', () => {
  assert.deepEqual(fixture().run(ref('b','.body.stock'),'gt',lit(0)),{result:true,branch:'true',operator:'gt'});
});
test('condition reads a transitive ancestor output', () => {
  assert.equal(fixture().run(ref('a','.body.stock'),'eq',lit(84)).result,true);
});
test('condition compares references from two different ancestors', () => {
  const {run} = fixture();
  assert.equal(run(ref('a','.body.stock'),'gt',ref('b','.body.stock')).result,true);
  assert.equal(run(ref('b','.body.stock'),'gt',ref('a','.body.stock')).result,false);
});
test('condition accepts a reference on the right side', () => {
  assert.equal(fixture().run(lit(10),'eq',ref('b','.body.stock')).result,true);
});
test('condition preserves referenced falsy and null values', () => {
  const {run} = fixture();
  for (const [key,value] of [['zero',0],['active',false],['empty',''],['nullable',null]]) assert.equal(run(ref('a','.body.'+key),'eq',lit(value)).result,true);
});
test('condition does not coerce referenced numeric strings', () => {
  const {run} = fixture();
  assert.equal(run(ref('a','.body.numericString'),'eq',lit(84)).result,false);
  assert.throws(()=>run(ref('a','.body.numericString'),'gt',lit(0)),/left\.value must resolve to a number/);
});
test('condition rejects nonnumeric referenced right operands for ordering', () => {
  const {run} = fixture();
  for (const key of ['numericString','nullable','active','empty']) assert.throws(()=>run(lit(0),'lte',ref('a','.body.'+key)),/right\.value must resolve to a number/);
});
test('condition rejects objects and arrays even for equality', () => {
  const {run} = fixture();
  for (const path of ['', '.body','.body.items']) assert.throws(()=>run(ref('a',path),'eq',lit(null)),ConditionEvaluationError);
});
test('condition accepts a whole output when it is a scalar', () => {
  const context = new ExecutionContext({nodes:[{id:'a'},{id:'condition'}],edges:[{source:'a',target:'condition'}]});
  context.recordOutput('a',null);
  assert.equal(evaluateCondition(config(ref('a'),'eq',lit(null)),'condition',new DataReferenceResolver(context)).result,true);
});
test('condition reports missing properties with the operand field', () => {
  const {run} = fixture();
  assert.throws(()=>run(lit(0),'eq',ref('a','.body.missing')), /right\.value: .*property unavailable/);
});
test('condition rejects unknown unrelated self and downstream references', () => {
  const {run} = fixture();
  for (const id of ['unknown','other','condition','end']) assert.throws(()=>run(ref(id),'eq',lit(84)),ConditionEvaluationError);
});
test('condition rejects an ancestor whose output is not available', () => {
  assert.throws(()=>fixture().run(ref('start'),'eq',lit(null)),/left\.value: .*not available/);
});
test('condition keeps reference-like literal strings uninterpreted', () => {
  const {run} = fixture();
  const literal = '{{nodes.missing.output}}';
  assert.equal(run(lit(literal),'eq',lit(literal)).result,true);
});
test('condition does not evaluate resolved reference-like strings twice', () => {
  assert.equal(fixture().run(ref('a','.body.template'),'eq',lit('{{nodes.b.output}}')).result,true);
});
test('condition validates config before attempting reference resolution', () => {
  const {run} = fixture();
  assert.throws(()=>run(ref('unknown'),'unsupported',lit(0)),ConditionConfigError);
  assert.throws(()=>run({kind:'reference',value:'prefix {{nodes.a.output}}'},'eq',lit(0)),ConditionConfigError);
});
test('condition output has only decision branch and operator and does not mutate config', () => {
  const {resolver} = fixture();
  const c = Object.freeze(config(Object.freeze(ref('a','.body.stock')),'gt',Object.freeze(lit(100))));
  assert.deepEqual(evaluateCondition(c,'condition',resolver),{result:false,branch:'false',operator:'gt'});
  assert.equal(c.right.value,100);
});
