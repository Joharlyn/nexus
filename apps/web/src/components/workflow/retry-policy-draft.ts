import {
  calculateRetryDelayMs,
  createDefaultRetryPolicyConfig,
  normalizeRetryPolicyConfig,
  validateRetryPolicyForMethod,
  type RetryBackoff,
  type RetryPolicyConfig,
} from '@nexus/execution-engine';

/** Keep numeric inputs as text until validation, including empty editing states. */
export type RetryPolicyDraft = {
  maxAttempts: string;
  backoff: RetryBackoff;
  initialDelayMs: string;
  maxDelayMs: string;
};

export function createRetryPolicyDraft(value?: RetryPolicyConfig): RetryPolicyDraft {
  const policy = value === undefined ? createDefaultRetryPolicyConfig() : normalizeRetryPolicyConfig(value);
  return {
    maxAttempts: String(policy.maxAttempts),
    backoff: policy.backoff,
    initialDelayMs: String(policy.initialDelayMs),
    maxDelayMs: String(policy.maxDelayMs),
  };
}

function integer(value: string, label: string): number {
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) {
    throw new Error(`${label} must be a whole number.`);
  }
  return Number(value);
}

/** A single attempt deliberately removes the opt-in field from the saved draft. */
export function buildRetryPolicyFromDraft(method: string, draft: RetryPolicyDraft): RetryPolicyConfig | undefined {
  const maxAttempts = integer(draft.maxAttempts, 'Maximum attempts');
  if (maxAttempts === 1) return undefined;
  return validateRetryPolicyForMethod(method, {
    maxAttempts,
    backoff: draft.backoff,
    initialDelayMs: integer(draft.initialDelayMs, 'Initial delay'),
    maxDelayMs: integer(draft.maxDelayMs, 'Maximum delay'),
  });
}

export function previewRetryPolicy(policy: RetryPolicyConfig | undefined) {
  if (!policy) return { delaysMs: [], totalDelayMs: 0 };
  const normalized = normalizeRetryPolicyConfig(policy);
  const delaysMs = Array.from({ length: normalized.maxAttempts - 1 }, (_, i) => calculateRetryDelayMs(normalized, i + 1));
  return { delaysMs, totalDelayMs: delaysMs.reduce((total, delay) => total + delay, 0) };
}
