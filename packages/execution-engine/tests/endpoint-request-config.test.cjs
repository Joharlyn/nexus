const {test} = require('node:test');
const assert = require('node:assert/strict');
const {normalizeEndpointRequestConfig: normalize, HttpRequestConfigError, MAX_ENDPOINT_CONFIG_BYTES} = require('../dist/index.js');
const rejects = (method, path, input) => assert.throws(() => normalize(method, path, input), e => e instanceof HttpRequestConfigError && e.message === 'Invalid standalone endpoint request configuration.');
test('endpoint defaults are independent and allow incomplete path drafts', () => {
  const a = normalize('GET','/products/:id', undefined);
  assert.deepEqual(a,{pathParameters:{},queryParameters:[],headers:[],timeoutMs:15000});
  a.headers.push({key:'Accept',value:'text/plain',enabled:true});
  assert.deepEqual(normalize('GET','/products/:id',{}).headers,[]);
});
test('endpoint configuration preserves static parameters, repeated rows, disabled rows and JSON types', () => {
  const input = {pathParameters:{id:'42'},queryParameters:[{key:'tag',value:'a'},{key:'tag',value:'b',enabled:false}],headers:[{key:'Accept',value:'application/json'}],body:{n:0,b:false,a:[null]},timeoutMs:30000};
  const result = normalize('PATCH','/products/{id}',input);
  assert.deepEqual(result,{...input,queryParameters:[{key:'tag',value:'a',enabled:true},input.queryParameters[1]],headers:[{...input.headers[0],enabled:true}]});
  assert.notEqual(result.body,input.body);
});
test('endpoint defaults distinguish absent body from explicit JSON null and reject GET bodies', () => {
  assert.equal(Object.hasOwn(normalize('POST','/',{}),'body'),false);
  assert.equal(normalize('POST','/',{body:null}).body,null);
  rejects('GET','/',{body:null});
});
test('endpoint defaults reject destination overrides and workflow-only fields even when disabled', () => {
  for(const input of [{url:'https://example.com'},{method:'GET'},{dynamicReferences:false},{retryPolicy:{}},{credentialReference:{credentialId:'x'}},{credential:'secret'},null,[]]) rejects('GET','/',input);
});
test('endpoint defaults reject restricted and duplicate headers including disabled authentication rows', () => {
  for(const key of ['Authorization','Cookie','X-API-Key','Host']) rejects('GET','/',{headers:[{key,value:'synthetic',enabled:false}]});
  rejects('GET','/',{headers:[{key:'Accept',value:'a'},{key:'accept',value:'b'}]});
});
test('endpoint defaults reject invalid routes and stale path parameter names', () => {
  rejects('GET','//other.test',{ }); rejects('GET','/products/:id',{pathParameters:{old:'1'}});
  rejects('GET','/products/{bad name}',{});
});
test('endpoint defaults reject workflow template openers in static values and JSON keys without echoing input', () => {
  const marker='{{nodes.synthetic.output}}';
  for(const input of [{pathParameters:{id:marker}},{queryParameters:[{key:'q',value:marker}]},{headers:[{key:'Accept',value:marker}]},{body:{[marker]:true}},{body:[marker]}]) rejects('POST','/:id',input);
});
test('endpoint defaults enforce narrower timeout and total UTF-8 budget', () => {
  assert.equal(MAX_ENDPOINT_CONFIG_BYTES,65536);
  rejects('GET','/',{timeoutMs:30001}); rejects('GET','/',{timeoutMs:999});
  rejects('POST','/',{body:'é'.repeat(33000)});
  rejects('GET','/',{queryParameters:Array.from({length:9},(_,i)=>({key:String(i),value:'a'.repeat(8192)}))});
});
