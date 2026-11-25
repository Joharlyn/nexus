const test = require('node:test');
const assert = require('node:assert/strict');
const { ExecutionContext } = require('../dist/execution-context.js');
const { DataReferenceResolver } = require('../dist/data-reference-resolver.js');
const { buildDynamicHttpRequestOptions, resolveDynamicHttpOptionsConfig } = require('../dist/dynamic-http-options.js');
const { buildHttpRequestOptions } = require('../dist/http-request-options.js');
const ref = key => `{{nodes.a.output.body.${key}}}`;
const row = (key,value,enabled=true) => ({key,value,enabled});
function fixture(extra={}) {
  const context = new ExecutionContext({nodes:['a','b','c','other'].map(id=>({id})),edges:[{source:'a',target:'b'},{source:'b',target:'c'}]});
  context.recordOutput('a',{body:{id:7,active:false,zero:0,empty:'',nil:null,obj:{id:7},arr:[1,2],text:'Nexus',template:'{{nodes.other.output}}',nested:{value:'{{nodes.other.output}}'},...extra}});
  context.recordOutput('other',{id:9});
  const resolver=new DataReferenceResolver(context);
  return {resolver,resolve:(config,node='b')=>resolveDynamicHttpOptionsConfig(config,node,resolver),build:(method,config,node='b')=>buildDynamicHttpRequestOptions(method,config,node,resolver)};
}
test('dynamic headers resolve strings numbers booleans and mixed templates',()=>{
  const {headers}=fixture().build('GET',{headers:[row('X-Id',ref('id')),row('X-Active',ref('active')),row('X-Label','id-'+ref('zero')),row('X-Text',ref('text')),row('X-Empty',ref('empty'))]});
  assert.deepEqual(['X-Id','X-Active','X-Label','X-Text','X-Empty'].map(key=>headers.get(key)),['7','false','id-0','Nexus','']);
});
test('disabled headers are not resolved or sent',()=>{
  const config={headers:[row('X-Disabled','{{invalid',false),row('X-Id',ref('id'))]};
  assert.deepEqual(fixture().resolve(config).headers[0],config.headers[0]);
  assert.equal(fixture().build('GET',config).headers.has('X-Disabled'),false);
});
test('header values reject null objects and arrays',()=>{
  for(const key of ['nil','obj','arr']) assert.throws(()=>fixture().build('GET',{headers:[row('X-Test',ref(key))]}),/headers\[0\].value.*Text interpolation/);
});
test('resolved header values reject injection and invalid ByteString characters',()=>{
  for(const text of ['one\r\nInjected: yes','a\u0000b','😀','\u007f']) assert.throws(()=>fixture({text}).build('GET',{headers:[row('X-Test',ref('text'))]}),/invalid HTTP header value/);
  assert.equal(fixture({text:'café'}).build('GET',{headers:[row('X-Test',ref('text'))]}).headers.get('X-Test'),'café');
});
test('resolved headers enforce length limits',()=>assert.throws(()=>fixture({text:'x'.repeat(8193)}).build('GET',{headers:[row('X-Test',ref('text'))]}),/8192/));
test('restricted and duplicate headers remain forbidden even with dynamic values',()=>{
  assert.throws(()=>fixture().build('GET',{headers:[row('Authorization',ref('text'),false)]}),/restricted/);
  assert.throws(()=>fixture().build('GET',{headers:[row('X-Test',ref('id')),row('x-test',ref('text'))]}),/duplicates/);
});
test('header names remain static and invalid template names are rejected',()=>assert.throws(()=>fixture().build('GET',{headers:[row(ref('text'),'value')]}),/invalid HTTP header name/));
test('JSON body exact references preserve scalar types',()=>{
  const body={id:ref('id'),active:ref('active'),zero:ref('zero'),empty:ref('empty'),nil:ref('nil'),text:ref('text')};
  assert.deepEqual(JSON.parse(fixture().build('POST',{body}).body),{id:7,active:false,zero:0,empty:'',nil:null,text:'Nexus'});
});
test('JSON body supports whole objects arrays and entire outputs',()=>{
  const f=fixture();
  assert.deepEqual(JSON.parse(f.build('POST',{body:ref('obj')}).body),{id:7});
  assert.deepEqual(JSON.parse(f.build('PUT',{body:ref('arr')}).body),[1,2]);
  assert.equal(JSON.parse(f.build('PATCH',{body:'{{nodes.a.output}}'}).body).body.id,7);
});
test('JSON body walks nested objects and arrays and keeps literal values',()=>{
  const body={items:[{id:ref('id'),nested:[ref('arr'),true,4,null,'literal']}],label:'customer-'+ref('id')};
  assert.deepEqual(fixture().resolve({body}).body,{items:[{id:7,nested:[[1,2],true,4,null,'literal']}],label:'customer-7'});
});
test('JSON object keys are never interpolated',()=>{
  const key=ref('id'); assert.deepEqual(fixture().resolve({body:{[key]:ref('id')}}).body,{[key]:7});
});
test('prototype-like literal JSON keys are preserved without mutation',()=>{
  const body=JSON.parse('{"__proto__":{"polluted":true},"constructor":"{{nodes.a.output.body.id}}"}');
  const result=fixture().resolve({body}).body;
  assert.equal(Object.getPrototypeOf(result),Object.prototype); assert.equal(Object.prototype.polluted,undefined);
  assert.equal(Object.hasOwn(result,'__proto__'),true); assert.equal(result.constructor,7);
});
test('resolved strings and nested returned data are never evaluated twice',()=>{
  const result=fixture().resolve({body:[ref('template'),ref('nested')],headers:[row('X-Test',ref('template'))]});
  assert.deepEqual(result.body,['{{nodes.other.output}}',{value:'{{nodes.other.output}}'}]); assert.equal(result.headers[0].value,'{{nodes.other.output}}');
});
test('escaped openers stay literal in headers and JSON body',()=>{
  const text='\\'+ref('id'); const r=fixture().resolve({headers:[row('X-Test',text)],body:text});
  assert.equal(r.headers[0].value,ref('id')); assert.equal(r.body,ref('id'));
});
test('mixed body templates reject non-text values with field context',()=>{
  for(const key of ['obj','arr','nil']) assert.throws(()=>fixture().resolve({body:{items:['prefix-'+ref(key)]}}),/body\["items"\]\[0\].*Text interpolation/);
});
test('missing outputs and malformed templates identify affected fields',()=>{
  assert.throws(()=>fixture().resolve({body:{id:ref('missing')}}),/body\["id"\].*unavailable/);
  assert.throws(()=>fixture().resolve({headers:[row('X-Test','{{invalid')]}),/headers\[0\].value.*closing/);
});
test('only ancestor references may resolve in headers and body',()=>{
  const f=fixture(); assert.equal(f.resolve({body:ref('id')},'c').body,7);
  for(const id of ['b','c','other']) {
    const value=`{{nodes.${id}.output}}`;
    assert.throws(()=>f.resolve({body:value}),/not an ancestor/);
    assert.throws(()=>f.resolve({headers:[row('X-Test',value)]}),/not an ancestor/);
  }
});
test('body expansion enforces UTF-8 byte budget including repeated references',()=>{
  assert.throws(()=>fixture({text:'é'.repeat(140000)}).resolve({body:ref('text')}),/262144/);
  assert.throws(()=>fixture({text:'x'.repeat(140000)}).resolve({body:[ref('text'),ref('text')]}),/262144/);
  assert.equal(fixture({text:'x'.repeat(262142)}).build('POST',{body:ref('text')}).body.length,262144);
});
test('body expansion enforces combined nesting depth',()=>{
  let obj=1; for(let i=0;i<32;i++) obj={nested:obj};
  assert.throws(()=>fixture({obj}).resolve({body:{result:ref('obj')}}),/nesting depth/);
  assert.deepEqual(fixture({obj}).resolve({body:ref('obj')}).body,obj);
});
test('absent body and explicit dynamic null stay distinct',()=>{
  const f=fixture(); assert.equal(f.build('POST',{}).body,undefined);
  assert.equal(f.build('POST',{body:ref('nil')}).body,'null');
  assert.throws(()=>f.build('GET',{body:ref('nil')}),/GET requests/);
});
test('options reuse content type timeout and method validation',()=>{
  const f=fixture({text:'application/merge-patch+json'});
  const r=f.build('PATCH',{headers:[row('Content-Type',ref('text'))],body:ref('obj'),timeoutMs:2000});
  assert.equal(r.timeoutMs,2000); assert.equal(r.headers.get('Content-Type'),'application/merge-patch+json');
  assert.equal(f.build('POST',{body:ref('obj')}).headers.get('Content-Type'),'application/json');
  assert.throws(()=>f.build('TRACE',{}),/Unsupported/);
});
test('resolution leaves URL configuration unchanged and never mutates original values',()=>{
  const config={pathParameters:{id:ref('id')},queryParameters:[row('q',ref('text'))],headers:[row('X-Test',ref('id'))],body:{id:ref('id')},timeoutMs:5000};
  const before=structuredClone(config); const r=fixture().resolve(config);
  assert.deepEqual(config,before); assert.deepEqual(r.pathParameters,config.pathParameters); assert.deepEqual(r.queryParameters,config.queryParameters); assert.equal(r.timeoutMs,5000);
  r.body.id=99; assert.deepEqual(config,before);
});
test('legacy static options preserve literal syntax without opt-in',()=>{
  const config={headers:[row('X-Test',ref('id'))],body:{id:ref('id')}};
  const result=buildHttpRequestOptions('POST',config); assert.equal(result.headers.get('X-Test'),ref('id')); assert.deepEqual(JSON.parse(result.body),config.body);
});
