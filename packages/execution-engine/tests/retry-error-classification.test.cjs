const test = require('node:test');
const assert = require('node:assert/strict');
const { classifyRetryFailure: classify } = require('../dist/retry-error-classification.js');
const http = statusCode => classify({ kind: 'http', statusCode });
const transport = error => classify({ kind: 'transport', error });
const coded = code => Object.assign(new Error('transport failure'), { code });

test('allows only the six selected HTTP retry statuses', () => {
  const allowed = [408, 429, 500, 502, 503, 504];
  for (let status = 100; status <= 599; status++) {
    const retryable = allowed.includes(status);
    assert.deepEqual(http(status), { retryable, reason: retryable ? 'http_retryable' : 'http_not_retryable', statusCode: status });
  }
});
test('malformed HTTP status is nonretryable and not coerced', () => {
  for (const status of [0, 99, 600, 503.5, NaN, Infinity, '503', null, undefined]) {
    assert.deepEqual(http(status), { retryable: false, reason: 'unknown' });
  }
});
test('actual local timeout is retryable independently of transport messages', () => {
  assert.deepEqual(classify({ kind: 'timeout' }), { retryable: true, reason: 'local_timeout' });
});
test('configuration reference cancellation and unknown failures never qualify', () => {
  for (const kind of ['configuration', 'reference', 'cancelled', 'unknown']) {
    assert.deepEqual(classify({ kind, error: coded('ECONNRESET'), statusCode: 503 }), { retryable: false, reason: kind });
  }
});
test('unrecognized failure category defaults to nonretryable', () => {
  assert.deepEqual(classify({ kind: 'other' }), { retryable: false, reason: 'unknown' });
});
test('recognizes explicit transient OS error codes', () => {
  for (const code of ['ECONNRESET', 'ECONNREFUSED', 'EPIPE', 'ETIMEDOUT', 'EAI_AGAIN', 'ENETUNREACH', 'EHOSTUNREACH']) {
    assert.deepEqual(transport(coded(code)), { retryable: true, reason: 'transient_transport', networkCode: code });
  }
});
test('recognizes explicit Undici transient error codes', () => {
  for (const code of ['UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT', 'UND_ERR_SOCKET']) {
    assert.equal(transport(coded(code)).retryable, true);
  }
});
test('recognizes native fetch style wrapped error causes', () => {
  assert.deepEqual(transport(new TypeError('fetch failed', { cause: coded('ECONNRESET') })),
    { retryable: true, reason: 'transient_transport', networkCode: 'ECONNRESET' });
});
test('recognizes nested error causes within the bounded traversal', () => {
  assert.equal(transport(new Error('outer', { cause: new Error('inner', { cause: coded('EAI_AGAIN') }) })).retryable, true);
});
test('permanent DNS TLS request and unknown codes are not retried', () => {
  for (const code of ['ENOTFOUND', 'CERT_HAS_EXPIRED', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'ERR_TLS_CERT_ALTNAME_INVALID', 'ERR_INVALID_URL', 'UND_ERR_INVALID_ARG', 'UND_ERR_ABORTED', 'SOMETHING_NEW']) {
    assert.deepEqual(transport(coded(code)), { retryable: false, reason: 'unclassified_transport' });
  }
});
test('generic fetch failures and messages containing codes do not qualify', () => {
  for (const error of [new TypeError('fetch failed'), new Error('ECONNRESET'), new Error('timeout 503'), 'ECONNRESET', {code:'ECONNRESET'}, null]) {
    assert.equal(transport(error).retryable, false);
  }
});
test('abort and timeout named exceptions do not establish local timer provenance', () => {
  for (const name of ['AbortError', 'TimeoutError']) {
    assert.equal(transport(new DOMException('aborted', name)).retryable, false);
    assert.equal(transport(Object.assign(coded('ECONNRESET'), { name })).retryable, false);
  }
});
test('explicit nontransient outer code cannot be overridden by nested cause', () => {
  const error = Object.assign(new Error('outer', { cause: coded('ECONNRESET') }), {code:'CERT_HAS_EXPIRED'});
  assert.equal(transport(error).retryable, false);
});
test('aggregate errors are conservatively not retried', () => {
  assert.equal(transport(new AggregateError([coded('ECONNRESET'), coded('ENOTFOUND')])).retryable, false);
});
test('cyclic and excessively deep cause chains are safely rejected', () => {
  const cyclic = new Error('cyclic'); cyclic.cause = cyclic;
  assert.equal(transport(cyclic).retryable, false);
  let nested = coded('ECONNRESET');
  for (let i = 0; i < 6; i++) nested = new Error('wrapper', {cause:nested});
  assert.equal(transport(nested).retryable, false);
});
test('does not execute accessors or trust inherited error codes', () => {
  let calls = 0;
  const err = new Error('x'); Object.defineProperty(err, 'code', {get(){calls++; return 'ECONNRESET';}});
  const err2 = new Error('x'); Object.defineProperty(err2, 'cause', {get(){calls++; return coded('ECONNRESET');}});
  class InheritedCode extends Error { get code(){calls++; return 'ECONNRESET';} }
  for (const error of [err, err2, new InheritedCode()]) assert.equal(transport(error).retryable, false);
  assert.equal(calls, 0);
});
test('classification exposes only bounded diagnostics and does not mutate errors', () => {
  const error = Object.freeze(Object.assign(new Error('private request information'), {code:'ECONNRESET'}));
  const first = transport(error); first.networkCode = 'changed';
  assert.deepEqual(transport(error), {retryable:true, reason:'transient_transport', networkCode:'ECONNRESET'});
  assert.equal(error.code, 'ECONNRESET');
});
