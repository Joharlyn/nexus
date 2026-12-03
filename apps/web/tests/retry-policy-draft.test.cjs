const test = require('node:test');
const assert = require('node:assert/strict');
const { createRetryPolicyDraft, buildRetryPolicyFromDraft, previewRetryPolicy } = require('../src/components/workflow/retry-policy-draft.ts');
const { normalizeHttpRequestConfig } = require('@nexus/execution-engine');
const active = (overrides = {}) => ({ ...createRetryPolicyDraft(), maxAttempts: '3', ...overrides });

test('legacy draft defaults to one attempt without adding a retry policy', () => {
  assert.deepEqual(createRetryPolicyDraft(), { maxAttempts: '1', backoff: 'exponential', initialDelayMs: '1000', maxDelayMs: '10000' });
  assert.equal(buildRetryPolicyFromDraft('GET', createRetryPolicyDraft()), undefined);
});
test('stored retry policy round trips with exact values and types', () => {
  const value = { maxAttempts: 4, backoff: 'fixed', initialDelayMs: 250, maxDelayMs: 500 };
  assert.deepEqual(buildRetryPolicyFromDraft('GET', createRetryPolicyDraft(value)), value);
});
test('draft creation is independent and never mutates stored policy', () => {
  const value = { maxAttempts: 2, backoff: 'fixed', initialDelayMs: 250, maxDelayMs: 500 };
  const draft = createRetryPolicyDraft(value); draft.initialDelayMs = '400';
  assert.equal(value.initialDelayMs, 250);
  assert.equal(createRetryPolicyDraft(value).initialDelayMs, '250');
});
test('single attempt remains valid for all supported methods and ignores inactive controls', () => {
  for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']) {
    assert.equal(buildRetryPolicyFromDraft(method, active({ maxAttempts: '1', initialDelayMs: '', maxDelayMs: '' })), undefined);
  }
});
test('automatic retries cannot be enabled for unsupported or unknown methods', () => {
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'get', '']) {
    assert.throws(() => buildRetryPolicyFromDraft(method, active()), /only supported for GET/);
  }
});
test('enabled policies reject missing, fractional, negative and nondecimal input', () => {
  for (const value of ['', ' ', '-250', '250.5', '1e3', '0x100', 'Infinity']) {
    for (const key of ['maxAttempts', 'initialDelayMs', 'maxDelayMs']) {
      assert.throws(() => buildRetryPolicyFromDraft('GET', active({ [key]: value })), /whole number/);
    }
  }
});
test('shared contract rejects out of range attempt and delay values', () => {
  for (const patch of [{maxAttempts:'0'}, {maxAttempts:'5'}, {initialDelayMs:'249'}, {initialDelayMs:'30001'}, {maxDelayMs:'249'}, {maxDelayMs:'60001'}]) {
    assert.throws(() => buildRetryPolicyFromDraft('GET', active(patch)));
  }
});
test('shared contract rejects maximum delay smaller than initial delay', () => {
  assert.throws(() => buildRetryPolicyFromDraft('GET', active({ initialDelayMs: '2000', maxDelayMs: '1000' })), /greater than or equal/);
});
test('fixed preview is constant and counts only waits between attempts', () => {
  const policy = buildRetryPolicyFromDraft('GET', active({ backoff: 'fixed', maxAttempts: '4' }));
  assert.deepEqual(previewRetryPolicy(policy), { delaysMs: [1000, 1000, 1000], totalDelayMs: 3000 });
});
test('exponential preview uses the same capped calculation as the engine', () => {
  const policy = buildRetryPolicyFromDraft('GET', active({ maxAttempts: '4', maxDelayMs: '2500' }));
  assert.deepEqual(previewRetryPolicy(policy), { delaysMs: [1000, 2000, 2500], totalDelayMs: 5500 });
});
test('disabled preview never invents a wait', () => {
  assert.deepEqual(previewRetryPolicy(undefined), { delaysMs: [], totalDelayMs: 0 });
});
test('saving an enabled or disabled draft preserves existing HTTP options', () => {
  const base = { pathParameters: { id: '21' }, headers: [{key:'X-Test',value:'example',enabled:true}], dynamicReferences:true, timeoutMs:15000 };
  const enabled = normalizeHttpRequestConfig({ ...base, retryPolicy: buildRetryPolicyFromDraft('GET', active()) });
  const { retryPolicy, ...rest } = enabled;
  assert.deepEqual(rest, normalizeHttpRequestConfig(base));
  assert.equal(retryPolicy.maxAttempts, 3);
  const disabled = buildRetryPolicyFromDraft('GET', active({ maxAttempts: '1' }));
  assert.equal(Object.hasOwn(normalizeHttpRequestConfig({ ...rest, ...(disabled ? { retryPolicy: disabled } : {}) }), 'retryPolicy'), false);
});
