import { appendRetryAttempt, MAX_RETRY_ATTEMPTS } from '@nexus/execution-engine';
import type { JsonObject, RetryAttemptRecord } from '@nexus/execution-engine';

export const RETRY_PAGE_SIZE = 250;
export const MAX_RETRY_HISTORY_BYTES = 16_384;
export type RetryAnalyticsStep = {
  nodeType: string;
  status: string;
  retryAttempts?: unknown;
  oversized?: boolean;
};
export type RetryCounts = {
  eligibleSteps: number;
  recordedSteps: number;
  unavailableSteps: number;
  invalidSteps: number;
  attempts: number;
  retries: number;
  retriedSteps: number;
  recoveredSteps: number;
  failedStepsWithRetries: number;
  terminalFailureSteps: number;
  openHistorySteps: number;
};
export type RetryMetrics = RetryCounts & { coveragePct: number | null };

export function emptyRetryCounts(): RetryCounts {
  return { eligibleSteps:0, recordedSteps:0, unavailableSteps:0, invalidSteps:0,
    attempts:0, retries:0, retriedSteps:0, recoveredSteps:0, failedStepsWithRetries:0,
    terminalFailureSteps:0, openHistorySteps:0 };
}
function increment(counts: RetryCounts, key: keyof RetryCounts, amount = 1): void {
  const value = counts[key] + amount;
  if (!Number.isSafeInteger(value) || value < 0) throw new Error('Invalid retry analytics aggregate.');
  counts[key] = value;
}

/** Accumulate a single step into a private request-local accumulator; never mutate its history. */
export function accumulateRetryStep(counts: RetryCounts, step: RetryAnalyticsStep): void {
  if (step.nodeType !== 'httpRequest' || !['RUNNING','SUCCESS','FAILED'].includes(step.status)) return;
  increment(counts,'eligibleSteps');
  const history = step.retryAttempts;
  if (step.oversized) { increment(counts,'invalidSteps'); return; }
  if (history == null || (Array.isArray(history) && history.length === 0)) {
    increment(counts,'unavailableSteps'); return;
  }
  if (!Array.isArray(history) || history.length > MAX_RETRY_ATTEMPTS) {
    increment(counts,'invalidSteps'); return;
  }
  let records: JsonObject[] = [];
  try {
    for (const entry of history) records = appendRetryAttempt(records, entry);
  } catch {
    increment(counts,'invalidSteps'); return;
  }
  const attempts = records as unknown as RetryAttemptRecord[];
  const last = attempts[attempts.length - 1];
  increment(counts,'recordedSteps');
  increment(counts,'attempts',attempts.length);
  increment(counts,'retries',attempts.length - 1);
  if (attempts.length > 1) {
    increment(counts,'retriedSteps');
    if (step.status === 'SUCCESS' && last.outcome === 'success') increment(counts,'recoveredSteps');
    if (step.status === 'FAILED') increment(counts,'failedStepsWithRetries');
  }
  if (last.outcome === 'failure') {
    if (last.nextDelayMs !== undefined) increment(counts,'openHistorySteps');
    else if (step.status === 'FAILED') increment(counts,'terminalFailureSteps');
  }
}
export function finishRetryMetrics(counts: RetryCounts): RetryMetrics {
  if (counts.eligibleSteps !== counts.recordedSteps + counts.unavailableSteps + counts.invalidSteps ||
      counts.attempts !== counts.recordedSteps + counts.retries) {
    throw new Error('Inconsistent retry analytics aggregate.');
  }
  return { ...counts, coveragePct: counts.eligibleSteps === 0 ? null : counts.recordedSteps / counts.eligibleSteps * 100 };
}
export function summarizeRetryMetrics(steps: readonly RetryAnalyticsStep[]): RetryMetrics {
  const counts = emptyRetryCounts();
  for (const step of steps) accumulateRetryStep(counts, step);
  return finishRetryMetrics(counts);
}
