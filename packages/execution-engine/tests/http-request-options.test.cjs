const test = require('node:test');
const assert = require('node:assert/strict');
const { buildHttpRequestOptions } = require('../dist/http-request-options.js');

test('legacy GET uses default Accept and timeout, no body', () => {
  const result = buildHttpRequestOptions('GET', undefined);
  assert.equal(result.timeoutMs, 15000);
  assert.equal(result.body, undefined);
  assert.equal(result.headers.get('accept'), 'application/json, text/plain;q=0.9, */*;q=0.8');
  assert.equal(result.headers.has('content-type'), false);
});
test('enabled headers override defaults case-insensitively; disabled rows are ignored', () => {
  const { headers } = buildHttpRequestOptions('GET', { headers: [
    { key: 'accept', value: 'text/plain' }, { key: 'X-Demo', value: 'nexus' },
    { key: 'X-Disabled', value: 'no', enabled: false },
  ] });
  assert.equal(headers.get('Accept'), 'text/plain');
  assert.equal(headers.get('x-demo'), 'nexus');
  assert.equal(headers.has('x-disabled'), false);
});
test('serializes JSON objects and adds content type', () => {
  const result = buildHttpRequestOptions('POST', { body: { title: 'Nexus', price: 10 } });
  assert.equal(result.body, '{"title":"Nexus","price":10}');
  assert.equal(result.headers.get('content-type'), 'application/json');
});
test('keeps explicit null distinct from omitted body', () => {
  assert.equal(buildHttpRequestOptions('POST', { body: null }).body, 'null');
  assert.equal(buildHttpRequestOptions('POST', {}).body, undefined);
});
test('serializes arrays and primitive JSON bodies', () => {
  for (const body of [[1, 2], false, 0, 'hello']) {
    assert.equal(buildHttpRequestOptions('PATCH', { body }).body, JSON.stringify(body));
  }
});
test('preserves explicitly configured content type', () => {
  const result = buildHttpRequestOptions('PUT', { body: { a: 1 }, headers: [{ key: 'Content-Type', value: 'application/merge-patch+json' }] });
  assert.equal(result.headers.get('content-type'), 'application/merge-patch+json');
});
test('rejects GET with any explicit JSON body', () => {
  for (const body of [null, {}, false, 0]) assert.throws(() => buildHttpRequestOptions('GET', { body }), /GET requests/);
});
test('rejects unsupported methods and restricted headers', () => {
  assert.throws(() => buildHttpRequestOptions('TRACE', {}), /Unsupported/);
  assert.throws(() => buildHttpRequestOptions('POST', { headers: [{ key: 'Authorization', value: 'secret' }] }), /restricted/);
});
test('uses configured timeout and validates bounds', () => {
  assert.equal(buildHttpRequestOptions('DELETE', { timeoutMs: 1000 }).timeoutMs, 1000);
  assert.throws(() => buildHttpRequestOptions('GET', { timeoutMs: 999 }), /timeoutMs/);
});
