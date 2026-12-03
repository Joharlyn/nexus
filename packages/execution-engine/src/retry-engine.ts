import { normalizeRetryPolicyConfig, validateRetryPolicyForMethod } from './retry-policy-config';
import { classifyRetryFailure } from './retry-error-classification';
import type { RetryFailure, RetryFailureClassification } from './retry-error-classification';

/** Only the HTTP adapter may establish failure provenance. Unexpected throws are never retried. */
export type RetryAttemptResult<T, F> =
  | { ok: true; value: T }
  | { ok: false; value: F; failure: RetryFailure; retryAfter?: string | null };

export type RetryStopReason =
  | 'success' | 'not_retryable' | 'attempt_limit' | 'retry_after_exceeds_limit' | 'retry_after_invalid';

export type RetryAttemptRecord = {
  attempt: number;
  startedAtMs: number;
  finishedAtMs: number;
  durationMs: number;
} & (
  | { outcome: 'success'; stopReason: 'success' }
  | ({ outcome: 'failure'; classification: RetryFailureClassification; retryAfterMs?: number } &
      ({ nextDelayMs: number; stopReason?: never } |
       { stopReason: Exclude<RetryStopReason, 'success'>; nextDelayMs?: never }))
);

export type RetryEngineOptions<T, F> = {
  method: string;
  policy?: unknown;
  attempt: (attemptNumber: number) => Promise<RetryAttemptResult<T, F>>;
  /** Called and awaited after every completed attempt, before sleeping or returning. */
  onAttempt?: (record: RetryAttemptRecord) => void | Promise<void>;
  sleep?: (delayMs: number) => Promise<void>;
  now?: () => number;
};

export type RetryEngineResult<T, F> = {
  outcome: RetryAttemptResult<T, F>;
  attempts: RetryAttemptRecord[];
};

/** failedAttempt is one-based: the first retry follows failed attempt 1. */
export function calculateRetryDelayMs(policyValue: unknown, failedAttempt: number): number {
  const policy = normalizeRetryPolicyConfig(policyValue);
  if (!Number.isInteger(failedAttempt) || failedAttempt < 1 || failedAttempt >= policy.maxAttempts) {
    throw new RangeError('A retry delay requires a failed attempt with another attempt remaining.');
  }
  const multiplier = policy.backoff === 'exponential' ? 2 ** (failedAttempt - 1) : 1;
  return Math.min(policy.maxDelayMs, policy.initialDelayMs * multiplier);
}

/** Accept delay-seconds or an IMF-fixdate HTTP date. Never shorten a server's valid wait. */
export function parseRetryAfterMs(header: string, nowMs: number): number | undefined {
  if (typeof header !== 'string' || !Number.isSafeInteger(nowMs) || nowMs < 0) return undefined;
  const value = header.replace(/^[\t ]+|[\t ]+$/g, '');
  if (/^[0-9]+$/.test(value)) {
    // A huge delay exceeds every supported policy; use a finite sentinel rather than overflow.
    return Math.min(Number.MAX_SAFE_INTEGER, Number(value) * 1000);
  }
  if (!/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), [0-9]{2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) [0-9]{4} [0-9]{2}:[0-9]{2}:[0-9]{2} GMT$/.test(value)) return undefined;
  const timestamp = Date.parse(value);
  // Reject normalized invalid dates and incorrect weekdays.
  if (!Number.isFinite(timestamp) || new Date(timestamp).toUTCString() !== value) return undefined;
  return Math.max(0, timestamp - nowMs);
}

const defaultSleep = (delayMs: number): Promise<void> =>
  new Promise(resolve => setTimeout(resolve, delayMs));

/** One node, bounded sequential attempts. Raw responses and exceptions are not copied into logs. */
export async function runWithRetry<T, F>(options: RetryEngineOptions<T, F>): Promise<RetryEngineResult<T, F>> {
  const policy = validateRetryPolicyForMethod(options.method, options.policy);
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? defaultSleep;
  const attempts: RetryAttemptRecord[] = [];
  async function record(entry: RetryAttemptRecord): Promise<void> {
    attempts.push(entry);
    // A persistence callback cannot mutate the internal record or cause a request retry.
    if (options.onAttempt) await options.onAttempt(entry.outcome === 'success'
      ? { ...entry } : { ...entry, classification: { ...entry.classification } });
  }
  for (let attempt = 1; attempt <= policy.maxAttempts; attempt++) {
    const startedAtMs = now();
    const outcome = await options.attempt(attempt);
    const finishedAtMs = now();
    const timing = { attempt, startedAtMs, finishedAtMs, durationMs: Math.max(0, finishedAtMs - startedAtMs) };
    if (outcome.ok) {
      await record({ ...timing, outcome: 'success', stopReason: 'success' });
      return { outcome, attempts };
    }
    const classification = classifyRetryFailure(outcome.failure);
    const failed = { ...timing, outcome: 'failure' as const, classification };
    if (!classification.retryable) {
      await record({ ...failed, stopReason: 'not_retryable' });
      return { outcome, attempts };
    }
    if (attempt === policy.maxAttempts) {
      await record({ ...failed, stopReason: 'attempt_limit' });
      return { outcome, attempts };
    }
    const delayMs = calculateRetryDelayMs(policy, attempt);
    let retryAfterMs: number | undefined;
    if (outcome.failure.kind === 'http' && outcome.retryAfter != null) {
      retryAfterMs = parseRetryAfterMs(outcome.retryAfter, finishedAtMs);
      if (retryAfterMs === undefined) {
        await record({ ...failed, stopReason: 'retry_after_invalid' });
        return { outcome, attempts };
      }
      if (retryAfterMs > policy.maxDelayMs) {
        await record({ ...failed, retryAfterMs, stopReason: 'retry_after_exceeds_limit' });
        return { outcome, attempts };
      }
    }
    const nextDelayMs = Math.max(delayMs, retryAfterMs ?? 0);
    await record({ ...failed, ...(retryAfterMs === undefined ? {} : { retryAfterMs }), nextDelayMs });
    await sleep(nextDelayMs);
  }
  throw new Error('Unreachable retry attempt state.');
}
