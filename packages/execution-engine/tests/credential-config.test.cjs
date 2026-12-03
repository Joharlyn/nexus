const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeCredentialSecret: secret, normalizeCredentialCreateInput: create,
  normalizeCredentialReference: ref, normalizeCredentialScope: scope, credentialDestinationOrigin: origin,
  assertCredentialScope: check, CredentialConfigError } = require('../dist/credential-config.js');
const invalid = (fn) => assert.throws(fn, CredentialConfigError);
const binding = {workspaceId:'ws_1', apiId:'api_1', origin:'https://api.example.test'};
const token = {kind:'bearerToken', token:'test-token.abc_123'};
test('API key header is normalized and secret is preserved', () => {
  const input = {kind:'apiKey', headerName:'X-API-Key', value:'test key'};
  assert.deepEqual(secret(input), {...input, headerName:'x-api-key'});
  assert.equal(input.headerName,'X-API-Key');
});
test('supported API key headers only', () => {
  for (const headerName of ['x-api-key','api-key','x-auth-token','x-access-token']) assert.equal(secret({kind:'apiKey',headerName,value:'test'}).headerName,headerName);
  for (const headerName of ['Authorization','Cookie','Host','X-Other-Key','x-api-key\r\n',' x-api-key']) invalid(()=>secret({kind:'apiKey',headerName,value:'test'}));
});
test('header values reject injection, whitespace edges and oversized values', () => {
  for (const value of ['', ' ', ' test', 'test ', 'x\r\ny', 'x\0', 'x\t', 'é', 'x'.repeat(4097), 42]) invalid(()=>secret({kind:'apiKey',headerName:'x-api-key',value}));
  assert.equal(secret({kind:'apiKey',headerName:'x-api-key',value:'x'.repeat(4096)}).value.length,4096);
});
test('Bearer accepts valid token without prefix and preserves case', () => {
  assert.deepEqual(secret(token),token);
  assert.equal(secret({kind:'bearerToken',token:'AbC+/='}).token,'AbC+/=');
});
test('Bearer rejects spaces, scheme prefixes and invalid characters', () => {
  for (const value of ['Bearer abc','a b','a=b','a:bc','{{nodes.x}}','é']) invalid(()=>secret({kind:'bearerToken',token:value}));
});
test('Basic preserves password spaces and colons', () => {
  const input={kind:'basicAuth',username:'user',password:' pass:word '};
  assert.deepEqual(secret(input),input);
});
test('Basic rejects colon in username, controls and unsupported encoding', () => {
  for (const username of ['','  ','a:b','a\r','é','x'.repeat(1025)]) invalid(()=>secret({kind:'basicAuth',username,password:'test'}));
  for (const password of ['','x\n','é','x'.repeat(1025)]) invalid(()=>secret({kind:'basicAuth',username:'user',password}));
});
test('rejects unknown kinds and secret shapes', () => {
  for (const value of [null,[],1,{}, {kind:'oauth'}, {...token,password:'x'}, {kind:'bearerToken'}, Object.create(token), new Date()]) invalid(()=>secret(value));
});
test('accessors, symbols and hidden fields cannot enter the contract', () => {
  const getter = {kind:'bearerToken',get token(){throw Error('must not execute');}};
  invalid(()=>secret(getter));
  invalid(()=>secret({...token,[Symbol('x')]:1}));
  invalid(()=>secret(Object.defineProperty({...token},'hidden',{value:true})));
});
test('errors never disclose supplied secret or unknown field names', () => {
  const marker='PRIVATE_TEST_MARKER';
  for (const input of [{kind:marker},{...token,[marker]:marker},{kind:'bearerToken',token:marker+'\n'}]) {
    assert.throws(()=>secret(input),err=>err instanceof CredentialConfigError && !err.message.includes(marker));
  }
});
test('creation accepts only name, API id and secret; scope is server assigned', () => {
  const input={name:' Example ',apiId:'api_1',secret:token};
  assert.deepEqual(create(input),{...input,name:'Example'});
  invalid(()=>create({...input,workspaceId:'ws_1'}));
  invalid(()=>create({...input,origin:binding.origin}));
  invalid(()=>create({...input,name:'\n'}));
});
test('workflow reference accepts only a literal ID and no secret', () => {
  assert.deepEqual(ref({credentialId:'cred_123'}),{credentialId:'cred_123'});
  for (const value of [undefined,null,'cred_123',{}, {credentialId:'{{nodes.x}}'}, {credentialId:'a b'}, {credentialId:'abc',secret:token}, {credentialId:'abc',token:'x'}]) invalid(()=>ref(value));
});
test('HTTPS origin is canonicalized and excludes path/query', () => {
  assert.equal(origin('https://API.Example.Test:443/v1?x=1'),binding.origin);
  assert.equal(origin('https://api.example.test:8443/v1'),'https://api.example.test:8443');
});
test('unsafe schemes, userinfo, malformed destinations and plain HTTP rejected', () => {
  for (const value of ['http://api.example.test','ftp://api.example.test','https://user:pass@api.example.test','https://@api.example.test','https:///api.example.test','https://api.example.test/#fragment','https://api.example.test\\x','https://api.example.test\n','https://']) invalid(()=>origin(value));
});
test('local HTTP is disabled by default and only exact test origin may be opted in', () => {
  invalid(()=>origin('http://127.0.0.1:4100/health'));
  assert.equal(origin('http://127.0.0.1:4100/health',true),'http://127.0.0.1:4100');
  for (const value of ['http://localhost:4100','http://127.1:4100','http://127.0.0.1:4101','http://192.168.1.1:4100','http://127.0.0.1:4100.example.test']) invalid(()=>origin(value,true));
});
test('scope requires exact canonical origin and server identifiers', () => {
  assert.deepEqual(scope(binding),binding);
  for(const value of [{...binding,origin:binding.origin+'/v1'},{...binding,origin:binding.origin+'/'},{...binding,workspaceId:''},{...binding,apiId:'x/y'},{...binding,secret:token}]) invalid(()=>scope(value));
});
test('scope rejects wrong workspace, API and origin including changed port', () => {
  assert.doesNotThrow(()=>check(binding,'ws_1','api_1',binding.origin+'/v2'));
  for (const args of [['ws_2','api_1',binding.origin],['ws_1','api_2',binding.origin],['ws_1','api_1','https://other.example.test'],['ws_1','api_1',binding.origin+':8443']]) invalid(()=>check(binding,...args));
});
test('existing HTTP configuration remains unchanged and accepts only a credential reference', () => {
  const {normalizeHttpRequestConfig: normalize} = require('../dist/http-request-config.js');
  assert.deepEqual(normalize(undefined),{pathParameters:{},queryParameters:[],headers:[],timeoutMs:15000});
  assert.deepEqual(normalize({credentialReference:{credentialId:'cred_1'}}).credentialReference,{credentialId:'cred_1'});
  assert.throws(()=>normalize({credentialReference:{credentialId:'cred_1',secret:'test'}}));
  assert.throws(()=>normalize({headers:[{key:'Authorization',value:'test'}]}));
});
