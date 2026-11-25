const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizeHttpRequestConfig: normalize,
  createDefaultHttpRequestConfig: defaults,
  HttpRequestConfigError,
} = require('../dist/http-request-config.js');

const row = (key, value, enabled = true) => ({ key, value, enabled });
const rejects = (value) => assert.throws(() => normalize(value), HttpRequestConfigError);

test('legacy workflows receive default configuration', () => {
  assert.deepEqual(normalize(undefined), {
    pathParameters: {}, queryParameters: [], headers: [], timeoutMs: 15000,
  });
});
test('default configurations do not share mutable state', () => {
  const first = defaults();
  first.headers.push(row('Accept', 'application/json'));
  assert.deepEqual(defaults().headers, []);
});
test('normalizes and preserves advanced configuration', () => {
  const input = { pathParameters: { id: '15' }, queryParameters: [row('limit', '10')],
    headers: [row('Accept', 'application/json')], body: { title: 'Product', price: 99 }, timeoutMs: 10000 };
  assert.deepEqual(normalize(input), input);
  assert.notEqual(normalize(input).body, input.body);
});
test('keeps repeated query keys and disabled rows in order', () => {
  const rows = [row('tag', 'a'), row('tag', 'b'), row('limit', '10', false)];
  assert.deepEqual(normalize({ queryParameters: rows }).queryParameters, rows);
});
test('omitted enabled flag defaults to true', () => {
  assert.deepEqual(normalize({ headers: [{ key: 'Accept', value: 'application/json' }] }).headers,
    [row('Accept', 'application/json')]);
});
test('distinguishes no body from an explicit JSON null', () => {
  assert.equal(Object.hasOwn(normalize({}), 'body'), false);
  assert.equal(normalize({ body: null }).body, null);
});
test('accepts JSON primitives and arrays', () => {
  for (const body of [0, false, '', [1, null, { a: true }]]) {
    assert.deepEqual(normalize({ body }).body, body);
  }
});
test('rejects invalid JSON bodies', () => {
  for (const body of [undefined, Infinity, NaN, new Date(), { a: undefined }, [, 1]]) rejects({ body });
});
test('rejects invalid configurations and unknown fields', () => {
  for (const value of [null, [], true, { timeOutMs: 2000 }, { headers: {} }, { queryParameters: Array(1) }]) rejects(value);
});
test('enforces timeout bounds and integer type', () => {
  for (const timeoutMs of [999, 120001, 1500.5, '15000', null]) rejects({ timeoutMs });
  for (const timeoutMs of [1000, 120000]) assert.equal(normalize({ timeoutMs }).timeoutMs, timeoutMs);
});
test('rejects invalid path parameter names and values', () => {
  for (const pathParameters of [{ 'bad key': 'x' }, { id: 15 }, JSON.parse('{"__proto__":"x"}')]) rejects({ pathParameters });
});
test('allows incomplete path parameters in drafts', () => {
  assert.deepEqual(normalize({ pathParameters: { id: '' } }).pathParameters, { id: '' });
});
test('rejects duplicate enabled headers regardless of case', () => {
  rejects({ headers: [row('Accept', 'a'), row('accept', 'b')] });
  assert.equal(normalize({ headers: [row('Accept', 'a'), row('accept', 'b', false)] }).headers.length, 2);
});
test('rejects restricted headers even when disabled', () => {
  for (const key of ['Authorization', 'Cookie', 'X-API-Key', 'Host', 'Content-Length']) {
    rejects({ headers: [row(key, 'x', false)] });
  }
});
test('rejects invalid header names, values and flags', () => {
  rejects({ headers: [row('bad name', 'x')] });
  rejects({ headers: [row('Accept', 'x\r\ny')] });
  rejects({ headers: [row('Accept', 'x', 'true')] });
});
test('enforces limits on row count, body size and nesting', () => {
  rejects({ queryParameters: Array.from({length: 101}, () => row('x', 'y')) });
  rejects({ body: 'é'.repeat(150000) });
  let body = null;
  for (let i = 0; i < 34; i++) body = [body];
  rejects({ body });
});
