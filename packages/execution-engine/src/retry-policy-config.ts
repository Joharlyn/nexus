/** V1 per-HTTP-node retry policy. maxAttempts includes the initial request. */
export type RetryBackoff = 'fixed' | 'exponential';
export type RetryPolicyConfig = {
  maxAttempts: number;
  backoff: RetryBackoff;
  initialDelayMs: number;
  maxDelayMs: number;
};

export const MAX_RETRY_ATTEMPTS = 4;
export const MIN_RETRY_DELAY_MS = 250;
export const MAX_INITIAL_RETRY_DELAY_MS = 30_000;
export const MAX_RETRY_DELAY_MS = 60_000;
export const DEFAULT_INITIAL_RETRY_DELAY_MS = 1_000;
export const DEFAULT_MAX_RETRY_DELAY_MS = 10_000;

export class RetryPolicyConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RetryPolicyConfigError';
  }
}

const FIELDS = ['maxAttempts', 'backoff', 'initialDelayMs', 'maxDelayMs'] as const;
const own = (value: object, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(value, key);

function fail(message: string): never {
  throw new RetryPolicyConfigError(message);
}

export function createDefaultRetryPolicyConfig(): RetryPolicyConfig {
  return {
    maxAttempts: 1,
    backoff: 'exponential',
    initialDelayMs: DEFAULT_INITIAL_RETRY_DELAY_MS,
    maxDelayMs: DEFAULT_MAX_RETRY_DELAY_MS,
  };
}

function boundedInteger(value: unknown, field: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    fail(`retryPolicy.${field} must be an integer between ${min} and ${max}.`);
  }
  return value;
}

/** Missing policy means no retries. Partial JSON configurations receive defaults. */
export function normalizeRetryPolicyConfig(value: unknown): RetryPolicyConfig {
  const defaults = createDefaultRetryPolicyConfig();
  if (value === undefined) return defaults;
  if (value === null || typeof value !== 'object' || Array.isArray(value) ||
      (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)) {
    fail('retryPolicy must be a plain object.');
  }
  // Only own data fields are accepted; no inherited values or accessors.
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== 'string' || !(FIELDS as readonly string[]).includes(key)) {
      fail('retryPolicy contains an unsupported field.');
    }
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !('value' in descriptor) || !descriptor.enumerable) {
      fail(`retryPolicy.${key} must be an enumerable data field.`);
    }
  }
  const record = value as Record<string, unknown>;
  const read = (field: keyof RetryPolicyConfig): unknown =>
    own(record, field) ? record[field] : defaults[field];
  const maxAttempts = boundedInteger(read('maxAttempts'), 'maxAttempts', 1, MAX_RETRY_ATTEMPTS);
  const backoff = read('backoff');
  if (backoff !== 'fixed' && backoff !== 'exponential') {
    fail('retryPolicy.backoff must be fixed or exponential.');
  }
  const initialDelayMs = boundedInteger(read('initialDelayMs'), 'initialDelayMs',
    MIN_RETRY_DELAY_MS, MAX_INITIAL_RETRY_DELAY_MS);
  const maxDelayMs = boundedInteger(read('maxDelayMs'), 'maxDelayMs',
    MIN_RETRY_DELAY_MS, MAX_RETRY_DELAY_MS);
  if (maxDelayMs < initialDelayMs) {
    fail('retryPolicy.maxDelayMs must be greater than or equal to initialDelayMs.');
  }
  return { maxAttempts, backoff, initialDelayMs, maxDelayMs };
}

/** Conservative V1 guard; call at prequeue validation AND before HTTP execution. */
export function validateRetryPolicyForMethod(method: string, value: unknown): RetryPolicyConfig {
  const policy = normalizeRetryPolicyConfig(value);
  if (policy.maxAttempts > 1 && method !== 'GET') {
    fail('Automatic retries are only supported for GET requests in V1.');
  }
  return policy;
}
