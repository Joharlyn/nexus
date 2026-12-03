import { appendRetryAttempt, MAX_RETRY_ATTEMPTS } from '@nexus/execution-engine';
import type { JsonObject, RetryAttemptRecord, RetryStopReason } from '@nexus/execution-engine';

export type RetryStep = { nodeType: string; status: string; retryAttempts?: unknown };
export type RetryHistory =
  | { kind: 'not_applicable' | 'unavailable' | 'invalid' }
  | { kind: 'recorded'; attempts: RetryAttemptRecord[]; recovered: boolean; pendingRetry: boolean };

/** Read only persisted completed attempts; never infer attempts from HTTP status or the current policy. */
export function readRetryHistory(step: RetryStep): RetryHistory {
  if (step.nodeType !== 'httpRequest' || step.status === 'SKIPPED' || step.status === 'PENDING') return { kind: 'not_applicable' };
  const value = step.retryAttempts;
  if (value == null || (Array.isArray(value) && value.length === 0)) return { kind: 'unavailable' };
  if (!Array.isArray(value) || value.length > MAX_RETRY_ATTEMPTS) return { kind: 'invalid' };
  try {
    let records: JsonObject[] = [];
    for (const entry of value) records = appendRetryAttempt(records, entry);
    // The shared validator has projected every record into the RetryAttemptRecord contract.
    const attempts = records as unknown as RetryAttemptRecord[];
    const last = attempts[attempts.length - 1];
    return { kind: 'recorded', attempts, recovered: step.status === 'SUCCESS' && attempts.length > 1 && last.outcome === 'success', pendingRetry: last.outcome === 'failure' && last.nextDelayMs !== undefined };
  } catch {
    return { kind: 'invalid' };
  }
}

export function summarizeRetryHistory(steps: readonly RetryStep[]) {
  let attempts = 0, retries = 0, recoveredSteps = 0, recordedSteps = 0, invalidSteps = 0;
  for (const step of steps) {
    const history = readRetryHistory(step);
    if (history.kind === 'invalid') invalidSteps++;
    if (history.kind !== 'recorded') continue;
    recordedSteps++;
    attempts += history.attempts.length;
    retries += history.attempts.length - 1;
    if (history.recovered) recoveredSteps++;
  }
  return { attempts, retries, recoveredSteps, recordedSteps, invalidSteps };
}

const STOP_LABELS: Record<RetryStopReason, string> = {
  success: 'Request succeeded',
  not_retryable: 'Non-retryable failure',
  attempt_limit: 'Attempt limit reached',
  retry_after_exceeds_limit: 'Retry-After exceeds the allowed delay',
  retry_after_invalid: 'Invalid Retry-After header',
};

export function retryStopLabel(reason: RetryStopReason): string { return STOP_LABELS[reason]; }

export function retryAttemptLabel(attempt: RetryAttemptRecord): string {
  if (attempt.outcome === 'success') return 'Request succeeded';
  const c = attempt.classification;
  if (c.statusCode !== undefined) return `HTTP ${c.statusCode}`;
  if (c.networkCode !== undefined) return `Transport error: ${c.networkCode}`;
  switch (c.reason) {
    case 'local_timeout': return 'Local request timeout';
    case 'unclassified_transport': return 'Unclassified transport error';
    case 'configuration': return 'Configuration error';
    case 'reference': return 'Reference resolution error';
    case 'cancelled': return 'Request cancelled';
    default: return 'Unknown failure';
  }
}
