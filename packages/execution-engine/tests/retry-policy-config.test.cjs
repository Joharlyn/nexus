const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createDefaultRetryPolicyConfig, normalizeRetryPolicyConfig,
  validateRetryPolicyForMethod, RetryPolicyConfigError,
} = require('../dist/retry-policy-config.js');
const defaults = { maxAttempts: 1, backoff: 'exponential', initialDelayMs: 1000, maxDelayMs: 10000 };
const invalid = value => assert.throws(() => normalizeRetryPolicyConfig(value), RetryPolicyConfigError);

test('legacy requests default to one total attempt and no automatic retry', () => {
  assert.deepEqual(normalizeRetryPolicyConfig(undefined), defaults);
  assert.deepEqual(normalizeRetryPolicyConfig({}), defaults);
});
test('default and normalized policies do not share mutable state', () => {
  const first = createDefaultRetryPolicyConfig(); first.maxAttempts = 4;
  assert.deepEqual(createDefaultRetryPolicyConfig(), defaults);
  const original = { maxAttempts: 3 }; const copy = normalizeRetryPolicyConfig(original);
  copy.maxAttempts = 2; assert.equal(original.maxAttempts, 3);
});
test('partial policy receives explicit backward compatible defaults', () => {
  assert.deepEqual(normalizeRetryPolicyConfig({ maxAttempts: 3 }), { ...defaults, maxAttempts: 3 });
});
test('normalization preserves a complete fixed or exponential policy', () => {
  for (const backoff of ['fixed', 'exponential']) {
    const input = { maxAttempts: 4, backoff, initialDelayMs: 500, maxDelayMs: 2000 };
    assert.deepEqual(normalizeRetryPolicyConfig(input), input);
  }
});
test('normalization accepts supported numeric boundaries', () => {
  assert.deepEqual(normalizeRetryPolicyConfig({ maxAttempts: 4, initialDelayMs: 30000, maxDelayMs: 60000 }),
    { maxAttempts: 4, backoff: 'exponential', initialDelayMs: 30000, maxDelayMs: 60000 });
  assert.deepEqual(normalizeRetryPolicyConfig({ initialDelayMs: 250, maxDelayMs: 250 }),
    { ...defaults, initialDelayMs: 250, maxDelayMs: 250 });
});
test('rejects non-object and non-plain policies', () => {
  for (const value of [null, [], '', 1, true, new Date(), Object.create({ maxAttempts: 4 })]) invalid(value);
});
test('accepts null-prototype JSON-like records without mutating input', () => {
  const input = Object.assign(Object.create(null), { maxAttempts: 2 });
  assert.deepEqual(normalizeRetryPolicyConfig(input), { ...defaults, maxAttempts: 2 });
  assert.equal(Object.getPrototypeOf(input), null);
});
test('rejects unknown fields and prototype-like keys', () => {
  for (const input of [{ enabled: true }, { retries: 3 }, { constructor: 1 }, JSON.parse('{"__proto__":{}}'), { prototype: 1 }]) invalid(input);
});
test('rejects accessors without executing them and rejects hidden fields', () => {
  let called = false;
  const input = { get maxAttempts() { called = true; return 3; } };
  invalid(input); assert.equal(called, false);
  invalid(Object.defineProperty({}, 'maxAttempts', { value: 3 }));
  invalid({ [Symbol('extra')]: true });
});
test('rejects zero, excessive, fractional and nonnumeric attempt counts', () => {
  for (const value of [0, -1, 5, 2.5, NaN, Infinity, '3', true, null, undefined]) invalid({ maxAttempts: value });
});
test('rejects unsupported backoff names and non-string backoff values', () => {
  for (const value of ['linear', 'FIXED', '', null, false, 1, undefined]) invalid({ backoff: value });
});
test('rejects initial delays outside bounds or noninteger delays', () => {
  for (const value of [0, 249, 30001, 500.5, '1000', null, NaN, Infinity, undefined]) invalid({ initialDelayMs: value });
});
test('rejects maximum delays outside bounds or noninteger delays', () => {
  for (const value of [0, 249, 60001, 500.5, '10000', null, NaN, Infinity, undefined]) invalid({ maxDelayMs: value });
});
test('rejects maximum delay smaller than initial delay for either backoff', () => {
  for (const backoff of ['fixed', 'exponential']) invalid({ backoff, initialDelayMs: 2000, maxDelayMs: 1000 });
  invalid({ initialDelayMs: 20000 });
});
test('disabling retries does not bypass configuration validation', () => {
  invalid({ maxAttempts: 1, backoff: 'invalid' });
  invalid({ maxAttempts: 1, initialDelayMs: 0 });
});
test('GET accepts explicit retry opt-in and retains normalized policy', () => {
  assert.deepEqual(validateRetryPolicyForMethod('GET', { maxAttempts: 3 }), { ...defaults, maxAttempts: 3 });
});
test('existing supported methods remain allowed when only one attempt is configured', () => {
  for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']) {
    assert.deepEqual(validateRetryPolicyForMethod(method, undefined), defaults);
    assert.deepEqual(validateRetryPolicyForMethod(method, { maxAttempts: 1 }), defaults);
  }
});
test('V1 rejects automatic retry for all non-GET methods and noncanonical names', () => {
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS', 'get', ' GET', '']) {
    assert.throws(() => validateRetryPolicyForMethod(method, { maxAttempts: 2 }), /only supported for GET/);
  }
});
