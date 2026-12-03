import type { JsonObject } from './types';
import { MAX_RETRY_ATTEMPTS, MIN_RETRY_DELAY_MS, MAX_RETRY_DELAY_MS } from './retry-policy-config';
import { classifyRetryFailure } from './retry-error-classification';
import type { RetryFailure } from './retry-error-classification';

export class RetryAttemptPersistenceError extends Error {
  constructor(message: string) { super(message); this.name = 'RetryAttemptPersistenceError'; }
}
function fail(message: string): never { throw new RetryAttemptPersistenceError(message); }
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)) fail('Invalid retry attempt object.');
  const record: Record<string, unknown> = Object.create(null);
  for (const key of Object.keys(value)) {
    const d = Object.getOwnPropertyDescriptor(value, key);
    if (!d || !('value' in d)) fail('Invalid retry attempt data field.');
    record[key] = d.value;
  }
  return record;
}
function integer(value: unknown, field: string, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) fail(`Invalid retry attempt ${field}.`);
  return value;
}
function classification(value: unknown): JsonObject {
  const c = object(value);
  let failure: RetryFailure;
  switch (c.reason) {
    case 'http_retryable': case 'http_not_retryable':
      failure = { kind: 'http', statusCode: integer(c.statusCode, 'statusCode', 100, 599) }; break;
    case 'local_timeout': failure = { kind: 'timeout' }; break;
    case 'transient_transport': {
      if (typeof c.networkCode !== 'string') fail('Invalid retry attempt network code.');
      failure = { kind: 'transport', error: Object.assign(new Error(), { code: c.networkCode }) }; break;
    }
    case 'unclassified_transport': failure = { kind: 'transport', error: new Error() }; break;
    case 'configuration': case 'reference': case 'cancelled': case 'unknown':
      failure = { kind: c.reason }; break;
    default: return fail('Invalid retry failure classification.');
  }
  const normalized = classifyRetryFailure(failure);
  if (normalized.reason !== c.reason || normalized.retryable !== c.retryable ||
      normalized.statusCode !== c.statusCode || normalized.networkCode !== c.networkCode) fail('Inconsistent retry failure classification.');
  return { ...normalized };
}

/** Explicit projection: persistence never retains response bodies, headers, exceptions or credentials. */
export function serializeRetryAttempt(value: unknown): JsonObject {
  const r = object(value);
  const attempt = integer(r.attempt, 'number', 1, MAX_RETRY_ATTEMPTS);
  const startedAtMs = integer(r.startedAtMs, 'startedAtMs');
  const finishedAtMs = integer(r.finishedAtMs, 'finishedAtMs');
  const durationMs = integer(r.durationMs, 'durationMs');
  if (durationMs !== Math.max(0, finishedAtMs - startedAtMs)) fail('Inconsistent retry attempt duration.');
  const timing = { attempt, startedAtMs, finishedAtMs, durationMs };
  if (r.outcome === 'success') {
    if (r.stopReason !== 'success' || r.nextDelayMs !== undefined || r.classification !== undefined || r.retryAfterMs !== undefined) fail('Invalid successful retry attempt.');
    return { ...timing, outcome: 'success', stopReason: 'success' };
  }
  if (r.outcome !== 'failure') fail('Invalid retry attempt outcome.');
  const c = classification(r.classification);
  const retryAfterMs = r.retryAfterMs === undefined ? undefined : integer(r.retryAfterMs, 'retryAfterMs');
  if (retryAfterMs !== undefined && c.reason !== 'http_retryable') fail('Unexpected Retry-After data.');
  const result: JsonObject = { ...timing, outcome: 'failure', classification: c };
  if (retryAfterMs !== undefined) result.retryAfterMs = retryAfterMs;
  if (r.nextDelayMs !== undefined) {
    const delay = integer(r.nextDelayMs, 'nextDelayMs', MIN_RETRY_DELAY_MS, MAX_RETRY_DELAY_MS);
    if (r.stopReason !== undefined || c.retryable !== true || attempt === MAX_RETRY_ATTEMPTS || delay < (retryAfterMs ?? 0)) fail('Invalid scheduled retry.');
    return { ...result, nextDelayMs: delay };
  }
  switch (r.stopReason) {
    case 'not_retryable': if (c.retryable !== false || retryAfterMs !== undefined) fail('Invalid nonretryable stop.'); break;
    case 'attempt_limit': if (c.retryable !== true || retryAfterMs !== undefined) fail('Invalid attempt limit stop.'); break;
    case 'retry_after_invalid': if (c.reason !== 'http_retryable' || retryAfterMs !== undefined || attempt === MAX_RETRY_ATTEMPTS) fail('Invalid Retry-After stop.'); break;
    case 'retry_after_exceeds_limit': if (c.reason !== 'http_retryable' || retryAfterMs === undefined || retryAfterMs <= MIN_RETRY_DELAY_MS || attempt === MAX_RETRY_ATTEMPTS) fail('Invalid Retry-After limit stop.'); break;
    default: return fail('Missing or invalid retry attempt stop reason.');
  }
  return { ...result, stopReason: r.stopReason };
}

/** Bounded append-only history, scoped to one execution step. Null means a legacy/no-attempt record. */
export function appendRetryAttempt(previous: unknown, value: unknown): JsonObject[] {
  const history = previous === null || previous === undefined ? [] : previous;
  if (!Array.isArray(history) || history.length >= MAX_RETRY_ATTEMPTS) fail('Invalid or full retry attempt history.');
  const records = Array.from(history, serializeRetryAttempt);
  const next = serializeRetryAttempt(value);
  for (let i = 0; i < records.length; i++) {
    if (records[i].attempt !== i + 1 || records[i].nextDelayMs === undefined) fail('Retry attempt history is not a continuing sequence.');
  }
  if (next.attempt !== records.length + 1) fail('Retry attempt must be appended in sequence.');
  return [...records, next];
}

/** Abstract storage port: a failed compare-and-set must never allow another HTTP request. */
export type RetryAttemptStorage = {
  read: () => Promise<unknown>;
  compareAndSet: (previous: unknown, next: JsonObject[]) => Promise<boolean>;
};
export async function persistRetryAttempt(storage: RetryAttemptStorage, value: unknown): Promise<void> {
  const previous = await storage.read();
  const next = appendRetryAttempt(previous, value);
  if (!(await storage.compareAndSet(previous, next))) fail('Retry attempt history changed or the step is no longer running.');
}
