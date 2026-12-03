const test = require('node:test');
const assert = require('node:assert/strict');
const { calculateRetryDelayMs, parseRetryAfterMs, runWithRetry } = require('../dist/retry-engine.js');
const { RetryPolicyConfigError } = require('../dist/retry-policy-config.js');
const policy = { maxAttempts: 4, backoff: 'exponential', initialDelayMs: 1000, maxDelayMs: 10000 };
const ok = value => ({ ok: true, value });
const fail = (failure, value = 'failed', retryAfter) => ({ ok: false, failure, value, retryAfter });
const http = (statusCode, retryAfter) => fail({ kind: 'http', statusCode }, { statusCode }, retryAfter);
const epoch = Date.UTC(2026, 11, 3, 0, 0, 0);
function harness(results, options = {}) {
  const calls = [], waits = [], records = [];
  let now = epoch;
  const run = () => runWithRetry({ method: 'GET', policy, now: () => now,
    attempt: async n => { calls.push(n); now += 15; assert.ok(n <= results.length, 'unexpected attempt'); return results[n - 1]; },
    sleep: async ms => { waits.push(ms); now += ms; },
    onAttempt: record => { records.push(record); }, ...options });
  return { run, calls, waits, records };
}
test('fixed delay stays constant for every retry', () => {
  assert.deepEqual([1, 2, 3].map(n => calculateRetryDelayMs({ ...policy, backoff: 'fixed' }, n)), [1000, 1000, 1000]);
});
test('exponential delay doubles and respects the policy maximum', () => {
  assert.deepEqual([1, 2, 3].map(n => calculateRetryDelayMs({ ...policy, maxDelayMs: 2500 }, n)), [1000, 2000, 2500]);
});
test('delay rejects invalid attempt numbers and a missing retry budget', () => {
  for (const n of [0, -1, 4, 1.5, NaN, '1']) assert.throws(() => calculateRetryDelayMs(policy, n), RangeError);
  assert.throws(() => calculateRetryDelayMs(undefined, 1), RangeError);
});
test('Retry-After accepts integer seconds and optional HTTP whitespace', () => {
  assert.equal(parseRetryAfterMs('  \t3\t', epoch), 3000);
  assert.equal(parseRetryAfterMs('0', epoch), 0);
  assert.equal(parseRetryAfterMs('0002', epoch), 2000);
});
test('Retry-After accepts IMF-fixdate and past dates have zero delay', () => {
  assert.equal(parseRetryAfterMs(new Date(epoch + 7000).toUTCString(), epoch + 500), 6500);
  assert.equal(parseRetryAfterMs(new Date(epoch - 1000).toUTCString(), epoch), 0);
});
test('Retry-After rejects malformed, ambiguous or unsupported values', () => {
  for (const value of ['', '-1', '+2', '1.2', '1e3', '1, 2', 'tomorrow', '2026-12-03', 'Thu, 31 Nov 2026 00:00:00 GMT', 'Wed, 03 Dec 2026 00:00:00 GMT', '2\n']) {
    assert.equal(parseRetryAfterMs(value, epoch), undefined, value);
  }
});
test('huge Retry-After values never overflow into a short retry', () => {
  assert.equal(parseRetryAfterMs('9'.repeat(400), epoch), Number.MAX_SAFE_INTEGER);
});
test('success on first attempt returns the exact value and no delay', async () => {
  const value = { body: { id: 21 } }; const h = harness([ok(value)]);
  const r = await h.run(); assert.equal(r.outcome.value, value); assert.deepEqual(h.calls, [1]); assert.deepEqual(h.waits, []);
  assert.equal(r.attempts[0].stopReason, 'success'); assert.equal(r.attempts[0].durationMs, 15);
});
test('legacy default remains one attempt even for a recoverable error', async () => {
  const h = harness([http(503)], { policy: undefined }); const r = await h.run();
  assert.equal(r.outcome.ok, false); assert.deepEqual(h.calls, [1]); assert.deepEqual(h.waits, []); assert.equal(r.attempts[0].stopReason, 'attempt_limit');
});
test('non-GET retry opt-in and invalid policy fail before invoking any operation', async () => {
  for (const opts of [{ method: 'POST' }, { policy: { maxAttempts: 5 } }]) {
    const h = harness([], opts); await assert.rejects(h.run(), RetryPolicyConfigError); assert.deepEqual(h.calls, []);
  }
});
test('legacy POST with one attempt remains supported', async () => {
  const h = harness([http(503)], { method: 'POST', policy: { maxAttempts: 1 } }); await h.run(); assert.deepEqual(h.calls, [1]); assert.deepEqual(h.waits, []);
});
test('recoverable HTTP failures followed by success use exponential delays', async () => {
  const h = harness([http(503), http(502), ok({ id: 21 })]); const r = await h.run();
  assert.deepEqual(h.calls, [1, 2, 3]); assert.deepEqual(h.waits, [1000, 2000]); assert.equal(r.outcome.ok, true);
  assert.deepEqual(r.attempts.map(x => x.outcome), ['failure', 'failure', 'success']);
  assert.equal(r.attempts[1].classification.statusCode, 502);
});
test('all attempts exhausted preserve the last failure and never sleep again', async () => {
  const last = http(504); const h = harness([http(500), http(503), http(502), last]); const r = await h.run();
  assert.equal(r.outcome, last); assert.deepEqual(h.calls, [1,2,3,4]); assert.deepEqual(h.waits, [1000,2000,4000]);
  assert.equal(r.attempts[3].stopReason, 'attempt_limit'); assert.equal(r.attempts[3].nextDelayMs, undefined);
});
test('permanent HTTP errors stop immediately even after a retryable failure', async () => {
  const last = http(401); const h = harness([http(503), last]); const r = await h.run();
  assert.equal(r.outcome, last); assert.deepEqual(h.calls, [1,2]); assert.deepEqual(h.waits, [1000]); assert.equal(r.attempts[1].stopReason, 'not_retryable');
});
test('reference configuration cancellation and unknown errors never retry', async () => {
  for (const kind of ['reference','configuration','cancelled','unknown']) {
    const h = harness([fail({kind})]); const r = await h.run(); assert.equal(r.attempts[0].stopReason, 'not_retryable'); assert.deepEqual(h.waits, []);
  }
});
test('explicit local timeout and recognized transport failures can recover', async () => {
  const error = new Error('socket closed'); error.code = 'ECONNRESET';
  const h = harness([fail({kind:'timeout'}), fail({kind:'transport', error}), ok('done')]); const r = await h.run();
  assert.deepEqual(h.waits, [1000,2000]); assert.equal(r.attempts[0].classification.reason, 'local_timeout'); assert.equal(r.attempts[1].classification.networkCode, 'ECONNRESET');
});
test('unclassified transport exceptions never retry based on their message', async () => {
  const h = harness([fail({kind:'transport', error: new Error('ECONNRESET')})]); const r = await h.run(); assert.equal(r.attempts[0].stopReason, 'not_retryable'); assert.deepEqual(h.waits, []);
});
test('server Retry-After extends but never shortens configured backoff', async () => {
  const h = harness([http(429, '3'), http(503, '0'), ok('done')]); const r = await h.run();
  assert.deepEqual(h.waits, [3000,2000]); assert.equal(r.attempts[0].retryAfterMs, 3000); assert.equal(r.attempts[1].retryAfterMs, 0);
});
test('server Retry-After date is evaluated against the completed attempt time', async () => {
  const h = harness([http(503, new Date(epoch+5000).toUTCString()), ok('done')]); await h.run(); assert.deepEqual(h.waits, [4985]);
});
test('server Retry-After equal to the maximum delay is allowed', async () => {
  const h = harness([http(429, '10'), ok('done')]); await h.run(); assert.deepEqual(h.waits, [10000]);
});
test('server Retry-After above the maximum stops rather than retrying early', async () => {
  for (const header of ['11','9'.repeat(400)]) {
    const last = http(429, header); const h = harness([last]); const r = await h.run(); assert.equal(r.outcome, last);
    assert.equal(r.attempts[0].stopReason, 'retry_after_exceeds_limit'); assert.deepEqual(h.waits, []);
  }
});
test('invalid Retry-After stops conservatively without sending another request', async () => {
  const h = harness([http(503, 'bad date')]); const r = await h.run(); assert.equal(r.attempts[0].stopReason, 'retry_after_invalid'); assert.deepEqual(h.calls, [1]); assert.deepEqual(h.waits, []);
});
test('missing Retry-After header falls back to the configured delay', async () => {
  const h = harness([http(503, null), ok('done')]); await h.run(); assert.deepEqual(h.waits, [1000]);
});
test('attempt records are sequential, bounded, and emitted before the next wait', async () => {
  const events = []; let now = epoch;
  const r = await runWithRetry({method:'GET', policy, now:()=>now,
    attempt: async n=>{events.push(`request${n}`); now+=12; return n===1?http(503):ok('done');},
    onAttempt: async record=>{ await Promise.resolve(); events.push(`record${record.attempt}`); },
    sleep: async ms=>{events.push(`sleep${ms}`); now+=ms;}});
  assert.deepEqual(events,['request1','record1','sleep1000','request2','record2']);
  assert.equal(r.attempts[1].startedAtMs-r.attempts[0].finishedAtMs,1000); assert.equal(r.attempts[1].durationMs,12);
});
test('attempt logs do not copy raw response bodies or exceptions and observers cannot mutate them', async () => {
  const secret = new Error('private diagnostic'); secret.code = 'ECONNRESET';
  const h = harness([fail({kind:'transport',error:secret},{secret:'private body'}), ok({secret:'private success'})], {
    onAttempt: record => { record.attempt = 99; if(record.classification) record.classification.retryable = false; } });
  const r = await h.run(); assert.equal(r.attempts[0].attempt,1); assert.equal(r.attempts[0].classification.retryable,true);
  assert.ok(!JSON.stringify(r.attempts).includes('private'));
});
test('unexpected thrown operation exceptions propagate without retries', async () => {
  const err = new Error('programming failure'); let calls=0;
  const h = harness([], { attempt: async()=>{calls++;throw err;} }); await assert.rejects(h.run(), e=>e===err); assert.equal(calls,1); assert.deepEqual(h.waits,[]);
});
test('persistence observer failure or sleep failure propagates without further requests', async () => {
  const err = new Error('infrastructure failure');
  for (const opts of [{onAttempt:async()=>{throw err;}},{sleep:async()=>{throw err;}}]) {
    const h = harness([http(503)],opts); await assert.rejects(h.run(),e=>e===err); assert.deepEqual(h.calls,[1]);
  }
});
