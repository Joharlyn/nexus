/** Analytics counts a cohort by execution creation time, not completion time. */
export const ANALYTICS_RANGES = ['7d', '30d', '90d'] as const;
export type AnalyticsRange = (typeof ANALYTICS_RANGES)[number];
export type AnalyticsWindow = {
  range: AnalyticsRange;
  start: Date;
  end: Date;
  days: string[];
};
export type AnalyticsExecutionStatus = 'PENDING' | 'RUNNING' | 'COMPLETED' | 'FAILED';
export type ExecutionCounts = {
  total: number;
  pending: number;
  running: number;
  completed: number;
  failed: number;
};
export type ExecutionAggregate = {
  status: AnalyticsExecutionStatus;
  count: number;
  durationCount: number;
  durationSumMs: number | null;
};
export type ExecutionMetrics = ExecutionCounts & {
  finished: number;
  successRatePct: number | null;
  averageDurationMs: number | null;
  durationSampleCount: number;
};
export type DailyExecutionAggregate = {
  day: string;
  status: AnalyticsExecutionStatus;
  count: number;
};
export type DailyActivity = ExecutionCounts & { day: string };

const DAY_MS = 86_400_000;
const STATUS_KEYS = {
  PENDING: 'pending', RUNNING: 'running', COMPLETED: 'completed', FAILED: 'failed',
} as const;
const RANGE_DAYS: Record<AnalyticsRange, number> = { '7d': 7, '30d': 30, '90d': 90 };
export class AnalyticsRangeError extends Error {
  constructor() { super('Analytics range must be 7d, 30d or 90d.'); this.name = 'AnalyticsRangeError'; }
}
export function parseAnalyticsRange(value: unknown = undefined): AnalyticsRange {
  if (value === undefined) return '7d';
  if (value === '7d' || value === '30d' || value === '90d') return value;
  throw new AnalyticsRangeError();
}
/** Includes today (partial UTC day). Both query bounds are fixed by a single clock reading. */
export function createAnalyticsWindow(range: AnalyticsRange, now = new Date()): AnalyticsWindow {
  const checkedRange = parseAnalyticsRange(range);
  const endMs = now.getTime();
  if (!Number.isFinite(endMs)) throw new Error('Invalid analytics clock.');
  const today = new Date(endMs);
  today.setUTCHours(0, 0, 0, 0);
  const dayCount = RANGE_DAYS[checkedRange];
  const startMs = today.getTime() - (dayCount - 1) * DAY_MS;
  const days = Array.from({ length: dayCount }, (_, i) =>
    new Date(startMs + i * DAY_MS).toISOString().slice(0, 10),
  );
  return { range: checkedRange, start: new Date(startMs), end: new Date(endMs), days };
}
function emptyCounts(): ExecutionCounts {
  return { total: 0, pending: 0, running: 0, completed: 0, failed: 0 };
}
function nonnegativeInteger(value: number): number {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error('Invalid analytics aggregate.');
  return value;
}
function add(a: number, b: number): number { return nonnegativeInteger(a + b); }
function addCount(counts: ExecutionCounts, status: AnalyticsExecutionStatus, count: number): void {
  if (!Object.prototype.hasOwnProperty.call(STATUS_KEYS, status)) throw new Error('Invalid analytics status.');
  const key = STATUS_KEYS[status];
  counts[key] = add(counts[key], nonnegativeInteger(count));
  counts.total = add(counts.total, count);
}
/** Only terminal executions contribute to success rate and duration. Missing durations are not zero. */
export function summarizeExecutionMetrics(rows: readonly ExecutionAggregate[]): ExecutionMetrics {
  const counts = emptyCounts();
  let durationSampleCount = 0;
  let sum = 0;
  const seen = new Set<AnalyticsExecutionStatus>();
  for (const row of rows) {
    if (seen.has(row.status)) throw new Error('Duplicate analytics status aggregate.');
    seen.add(row.status);
    addCount(counts, row.status, row.count);
    if (row.status !== 'COMPLETED' && row.status !== 'FAILED') continue;
    const samples = nonnegativeInteger(row.durationCount);
    if (samples > row.count || (samples === 0 ? row.durationSumMs !== null : row.durationSumMs === null)) {
      throw new Error('Invalid analytics duration aggregate.');
    }
    if (samples > 0) {
      sum = add(sum, nonnegativeInteger(row.durationSumMs!));
      durationSampleCount = add(durationSampleCount, samples);
    }
  }
  const finished = add(counts.completed, counts.failed);
  return {
    ...counts, finished,
    successRatePct: finished === 0 ? null : (counts.completed / finished) * 100,
    averageDurationMs: durationSampleCount === 0 ? null : Math.round(sum / durationSampleCount),
    durationSampleCount,
  };
}
/** Fill missing days/statuses without inventing executions; SQL groups must be unique. */
export function buildDailyActivity(window: AnalyticsWindow, rows: readonly DailyExecutionAggregate[]): DailyActivity[] {
  const days = new Map(window.days.map(day => [day, { day, ...emptyCounts() }]));
  const seen = new Map<string, Set<AnalyticsExecutionStatus>>();
  for (const row of rows) {
    const bucket = days.get(row.day);
    if (!bucket) throw new Error('Analytics day outside selected window.');
    let statuses = seen.get(row.day);
    if (!statuses) { statuses = new Set(); seen.set(row.day, statuses); }
    if (statuses.has(row.status)) throw new Error('Duplicate daily analytics aggregate.');
    statuses.add(row.status);
    addCount(bucket, row.status, row.count);
  }
  return Array.from(days.values());
}
