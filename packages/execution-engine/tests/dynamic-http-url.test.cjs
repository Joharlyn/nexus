const test = require('node:test');
const assert = require('node:assert/strict');
const { ExecutionContext } = require('../dist/execution-context.js');
const { DataReferenceResolver } = require('../dist/data-reference-resolver.js');
const { HttpRequestConfigError } = require('../dist/http-request-config.js');
const { buildHttpRequestUrl } = require('../dist/http-request-url.js');
const { buildDynamicHttpRequestUrl, resolveDynamicHttpUrlConfig } = require('../dist/dynamic-http-url.js');
const base = 'https://example.com/api';
const ref = key => `{{nodes.a.output.body.${key}}}`;
const row = (key, value, enabled = true) => ({key, value, enabled});
function fixture(overrides = {}) {
  const context = new ExecutionContext({nodes: ['a','b','c','other'].map(id => ({id})), edges:[{source:'a',target:'b'},{source:'b',target:'c'}]});
  context.recordOutput('a', {body:{id:7, active:false, zero:0, empty:'', nil:null, obj:{id:7}, arr:[1,2], special:'a/b ?#%é', query:'a&admin=true#x', template:'{{nodes.other.output}}', ...overrides}});
  context.recordOutput('other', {id:9});
  const resolver = new DataReferenceResolver(context);
  return {resolver, build:(path,config,consumer='b',origin=base)=>buildDynamicHttpRequestUrl(origin,path,config,consumer,resolver)};
}
test('dynamic path accepts numeric references and repeated placeholders',()=>{
  assert.equal(fixture().build('/users/:id/{id}',{pathParameters:{id:ref('id')}}),base+'/users/7/7');
});
test('dynamic path accepts transitive ancestors',()=>{
  assert.equal(fixture().build('/:id',{pathParameters:{id:ref('id')}},'c'),base+'/7');
});
test('dynamic path encodes reserved characters as one segment',()=>{
  assert.equal(fixture().build('/:id',{pathParameters:{id:ref('special')}}),base+'/a%2Fb%20%3F%23%25%C3%A9');
});
test('dynamic path cannot replace the registered origin',()=>{
  const url = new URL(fixture({special:'https://evil.test/x'}).build('/:id',{pathParameters:{id:ref('special')}}));
  assert.equal(url.origin,'https://example.com'); assert.equal(url.pathname,'/api/https%3A%2F%2Fevil.test%2Fx');
});
test('dynamic path rejects empty, blank, dot and control values',()=>{
  for(const special of ['', '  ', '.', '..', '\n']) assert.throws(()=>fixture({special}).build('/:id',{pathParameters:{id:ref('special')}}),HttpRequestConfigError);
  assert.throws(()=>fixture().build('/:id',{}),/Path parameter "id"/);
});
test('dynamic query resolves scalars and mixed templates',()=>{
  const url = new URL(fixture().build('/posts',{queryParameters:[row('id',ref('id')),row('active',ref('active')),row('zero',ref('zero')),row('q','user-'+ref('id')),row('empty',ref('empty'))]}));
  assert.deepEqual([...url.searchParams],[['id','7'],['active','false'],['zero','0'],['q','user-7'],['empty','']]);
});
test('dynamic query preserves existing values and repeated keys in order',()=>{
  const url = new URL(fixture().build('/posts?tag=old',{queryParameters:[row('tag',ref('id')),row('tag','next')]}));
  assert.deepEqual(url.searchParams.getAll('tag'),['old','7','next']);
});
test('dynamic query cannot inject additional parameters or fragments',()=>{
  const url = new URL(fixture().build('/posts',{queryParameters:[row('q',ref('query'))]}));
  assert.deepEqual([...url.searchParams],[['q','a&admin=true#x']]); assert.equal(url.hash,'');
});
test('disabled query values and unused path values are not evaluated',()=>{
  const config={pathParameters:{unused:'{{invalid'},queryParameters:[row('ignored','{{invalid',false),row('q',ref('id'))]};
  assert.equal(fixture().build('/posts',config),base+'/posts?q=7');
});
test('null objects and arrays fail in both URL parameter types',()=>{
  for(const key of ['nil','obj','arr']) {
    assert.throws(()=>fixture().build('/:id',{pathParameters:{id:ref(key)}}),/pathParameters.id.*Text interpolation/);
    assert.throws(()=>fixture().build('/posts',{queryParameters:[row('q',ref(key))]}),/queryParameters\[0\].value.*Text interpolation/);
  }
});
test('missing output properties and malformed templates include field context',()=>{
  assert.throws(()=>fixture().build('/:id',{pathParameters:{id:ref('missing')}}),/pathParameters.id.*unavailable/);
  assert.throws(()=>fixture().build('/posts',{queryParameters:[row('q','{{invalid')]}),/queryParameters\[0\].value.*closing/);
});
test('URL references cannot read unrelated self or downstream nodes',()=>{
  for(const id of ['other','b','c']) assert.throws(()=>fixture().build('/posts',{queryParameters:[row('q',`{{nodes.${id}.output}}`)]}),/not an ancestor/);
});
test('resolved values are never interpreted a second time',()=>{
  const url = new URL(fixture().build('/posts',{queryParameters:[row('q',ref('template'))]}));
  assert.equal(url.searchParams.get('q'),'{{nodes.other.output}}');
});
test('escaped openers remain literal in dynamic parameters',()=>{
  const url = new URL(fixture().build('/posts',{queryParameters:[row('q','\\'+ref('id'))]}));
  assert.equal(url.searchParams.get('q'),ref('id'));
});
test('only parameter values are dynamic, not query keys or endpoint metadata',()=>{
  const url = new URL(fixture().build('/posts?q={{literal}}',{queryParameters:[row(ref('id'),ref('id'))]}));
  assert.equal(url.searchParams.get('q'),'{{literal}}'); assert.equal(url.searchParams.get(ref('id')),'7');
  assert.throws(()=>fixture().build('/{{nodes.a.output}}',{}),HttpRequestConfigError);
});
test('resolved values must still obey configuration length and Unicode constraints',()=>{
  assert.throws(()=>fixture({special:'x'.repeat(8193)}).build('/:id',{pathParameters:{id:ref('special')}}),/8192/);
  assert.throws(()=>fixture({special:'x'.repeat(8193)}).build('/posts',{queryParameters:[row('q',ref('special'))]}),/8192/);
  assert.throws(()=>fixture({special:'\ud800'}).build('/posts',{queryParameters:[row('q',ref('special'))]}),/Unicode/);
});
test('URL resolution does not mutate configuration or resolve headers and body',()=>{
  const config={pathParameters:{id:ref('id')},queryParameters:[row('q',ref('active')),row('ignored',ref('missing'),false)],headers:[row('X-Test',ref('id'))],body:{id:ref('id')},timeoutMs:5000};
  const before=structuredClone(config); const result=resolveDynamicHttpUrlConfig('/:id',config,'b',fixture().resolver);
  assert.deepEqual(config,before); assert.equal(result.pathParameters.id,'7'); assert.equal(result.queryParameters[0].value,'false'); assert.deepEqual(result.queryParameters[1],config.queryParameters[1]); assert.deepEqual(result.headers,config.headers); assert.deepEqual(result.body,config.body); assert.equal(result.timeoutMs,5000);
});
test('legacy static URLs preserve literal template syntax when not opted in',()=>{
  const config={queryParameters:[row('q',ref('id'))]};
  assert.equal(new URL(buildHttpRequestUrl(base,'/posts',config)).searchParams.get('q'),ref('id'));
  assert.equal(fixture().build('/posts'),base+'/posts');
});
