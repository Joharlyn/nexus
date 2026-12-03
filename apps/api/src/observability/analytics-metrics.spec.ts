import assert from 'node:assert/strict';
import { buildDailyActivity, createAnalyticsWindow, parseAnalyticsRange, summarizeExecutionMetrics } from './analytics-metrics';
import type { ExecutionAggregate } from './analytics-metrics';

const now = new Date('2026-12-03T05:29:25.000Z');
const row = (status: ExecutionAggregate['status'], count: number, durationCount = 0, durationSumMs: number | null = null): ExecutionAggregate =>
  ({ status, count, durationCount, durationSumMs });

test('defaults only an omitted range to seven days', () => {
  assert.equal(parseAnalyticsRange(), '7d');
  for (const range of ['7d', '30d', '90d']) assert.equal(parseAnalyticsRange(range), range);
});
test('rejects invalid ranges and repeated query values', () => {
  for (const value of [null, '', '1d', '7D', ' 7d', 7, ['7d'], {}, '__proto__']) assert.throws(() => parseAnalyticsRange(value));
});
test('window includes today and six preceding UTC dates', () => {
  const w = createAnalyticsWindow('7d', now);
  assert.equal(w.start.toISOString(), '2026-11-27T00:00:00.000Z');
  assert.equal(w.end.toISOString(), now.toISOString());
  assert.equal(w.days.length, 7);
  assert.equal(w.days[6], '2026-12-03');
});
test('all ranges have exact calendar-day counts and ordered buckets', () => {
  for (const [range, count] of [['7d', 7], ['30d', 30], ['90d', 90]] as const) {
    const w = createAnalyticsWindow(range, now);
    assert.equal(w.days.length, count);
    assert.equal(new Set(w.days).size, count);
    assert.deepEqual(w.days, [...w.days].sort());
  }
});
test('UTC calendar buckets do not shift across timezone offsets or leap day', () => {
  const w = createAnalyticsWindow('7d', new Date('2024-03-01T00:30:00-04:00'));
  assert.equal(w.days[0], '2024-02-24');
  assert.ok(w.days.includes('2024-02-29'));
});
test('midnight yields an empty current-day interval, not a future end time', () => {
  const w = createAnalyticsWindow('7d', new Date('2026-12-03T00:00:00Z'));
  assert.equal(w.end.toISOString(), '2026-12-03T00:00:00.000Z');
  assert.equal(w.days.at(-1), '2026-12-03');
});
test('window does not mutate or retain the caller clock', () => {
  const clock = new Date(now); const w = createAnalyticsWindow('7d', clock);
  assert.equal(clock.getTime(), now.getTime());
  clock.setUTCFullYear(2020); assert.equal(w.end.getTime(), now.getTime());
  assert.throws(() => createAnalyticsWindow('7d', new Date(NaN)));
});
test('empty workspace has zero counts and unavailable rates and duration', () => {
  assert.deepEqual(summarizeExecutionMetrics([]), { total: 0, pending: 0, running: 0, completed: 0, failed: 0, finished: 0, successRatePct: null, averageDurationMs: null, durationSampleCount: 0 });
});
test('pending and running are excluded from the terminal success rate and duration', () => {
  const m = summarizeExecutionMetrics([row('PENDING', 3, 1, 50), row('RUNNING', 2, 1, 100), row('COMPLETED', 8, 8, 800), row('FAILED', 2, 2, 400)]);
  assert.deepEqual(m, { total: 15, pending: 3, running: 2, completed: 8, failed: 2, finished: 10, successRatePct: 80, averageDurationMs: 120, durationSampleCount: 10 });
});
test('success rate distinguishes all failures, all successes and no terminal runs', () => {
  assert.equal(summarizeExecutionMetrics([row('FAILED', 2)]).successRatePct, 0);
  assert.equal(summarizeExecutionMetrics([row('COMPLETED', 2)]).successRatePct, 100);
  assert.equal(summarizeExecutionMetrics([row('RUNNING', 2)]).successRatePct, null);
});
test('duration uses actual sample counts, not a mean of status averages', () => {
  const m = summarizeExecutionMetrics([row('COMPLETED', 10, 3, 301), row('FAILED', 5, 1, 1000)]);
  assert.equal(m.durationSampleCount, 4); assert.equal(m.averageDurationMs, 325);
});
test('null duration is not counted but a measured zero is valid', () => {
  assert.equal(summarizeExecutionMetrics([row('COMPLETED', 2)]).averageDurationMs, null);
  assert.equal(summarizeExecutionMetrics([row('COMPLETED', 2, 1, 0)]).averageDurationMs, 0);
});
test('rejects malformed and duplicate grouped metrics', () => {
  for (const rows of [[row('COMPLETED', -1)], [row('FAILED', 1.5)], [row('COMPLETED', 1, 2, 1)], [row('FAILED', 1, 1, null)], [row('FAILED', 1, 0, 0)], [row('FAILED', 1, 1, -1)], [row('FAILED', 1), row('FAILED', 2)], [row('PENDING', Number.MAX_SAFE_INTEGER), row('RUNNING', 1)]]) {
    assert.throws(() => summarizeExecutionMetrics(rows));
  }
  assert.throws(() => summarizeExecutionMetrics([row('UNKNOWN' as ExecutionAggregate['status'], 1)]));
});
test('daily activity fills missing dates and status groups without mutating inputs', () => {
  const w = createAnalyticsWindow('7d', now);
  const rows = Object.freeze([Object.freeze({ day: '2026-12-03', status: 'COMPLETED' as const, count: 2 }), Object.freeze({ day: '2026-12-03', status: 'FAILED' as const, count: 1 }), Object.freeze({ day: '2026-11-27', status: 'RUNNING' as const, count: 1 })]);
  const data = buildDailyActivity(w, rows);
  assert.equal(data.length, 7); assert.deepEqual(data[0], { day: '2026-11-27', total: 1, pending: 0, running: 1, completed: 0, failed: 0 });
  assert.equal(data[1].total, 0); assert.equal(data[6].total, 3); assert.equal(data[6].completed, 2);
  assert.equal(data.reduce((sum, day) => sum + day.total, 0), 4);
});
test('daily activity rejects duplicates, out-of-range dates and invalid counts', () => {
  const w = createAnalyticsWindow('7d', now);
  const r = { day: w.days[0], status: 'FAILED' as const, count: 2 };
  assert.throws(() => buildDailyActivity(w, [r, r]));
  assert.throws(() => buildDailyActivity(w, [{ ...r, day: '2026-11-26' }]));
  assert.throws(() => buildDailyActivity(w, [{ ...r, count: -2 }]));
});
