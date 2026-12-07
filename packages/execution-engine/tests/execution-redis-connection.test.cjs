const test = require('node:test');
const assert = require('node:assert/strict');
const { readExecutionRedisConnection } = require('../dist/index.js');

test('Redis address defaults when environment values are absent or empty', () => {
  for (const [host, port] of [[undefined, undefined], ['', ''], ['  ', undefined]]) {
    assert.deepEqual(readExecutionRedisConnection(host, port), { host: '127.0.0.1', port: 6379 });
  }
});
test('Redis address preserves configured host and isolated port', () => {
  assert.deepEqual(readExecutionRedisConnection('  redis.internal  ', '56379'), { host: 'redis.internal', port: 56379 });
  assert.deepEqual(readExecutionRedisConnection('::1', '6379'), { host: '::1', port: 6379 });
});
test('Redis port accepts the inclusive TCP port boundaries', () => {
  for (const port of [1, 65535]) assert.equal(readExecutionRedisConnection(undefined, String(port)).port, port);
});
test('Redis port preserves previous numeric conversion semantics', () => {
  for (const [raw, expected] of [[' 6379 ', 6379], ['06379', 6379], ['1e3', 1000], ['0x18eb', 6379], ['6379.0', 6379]]) {
    assert.equal(readExecutionRedisConnection(undefined, raw).port, expected);
  }
});
test('Redis port rejects invalid values without exposing input or falling back', () => {
  for (const raw of ['0', '-1', '65536', '3.5', ' ', 'Infinity', 'NaN', 'private-value']) {
    assert.throws(() => readExecutionRedisConnection(undefined, raw), { message: 'REDIS_PORT must be a valid TCP port.' });
  }
});
test('Redis address returns fresh options with no shared connection policies', () => {
  const first = readExecutionRedisConnection(undefined, undefined);
  first.port = 1;
  assert.deepEqual(readExecutionRedisConnection(undefined, undefined), { host: '127.0.0.1', port: 6379 });
});
