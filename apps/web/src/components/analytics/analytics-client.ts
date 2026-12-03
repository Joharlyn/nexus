export const ANALYTICS_RANGES = ['7d', '30d', '90d'] as const;
export type AnalyticsRange = typeof ANALYTICS_RANGES[number];
const statusKeys = ['pending','running','completed','failed'] as const;
export const ACTIVITY_STATES = ['completed','failed','running','pending'] as const;
const retryKeys = ['eligibleSteps','recordedSteps','unavailableSteps','invalidSteps','attempts','retries','retriedSteps','recoveredSteps','failedStepsWithRetries','terminalFailureSteps','openHistorySteps'] as const;
function invalid(): never { throw new Error('Invalid analytics response.'); }
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid();
  return value as Record<string, unknown>;
}
function count(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) return invalid();
  return value;
}
function text(value: unknown): string { if (typeof value !== 'string' || !value.trim()) return invalid(); return value; }
function iso(value: unknown): string {
  const s = text(value); const d = new Date(s);
  if (!Number.isFinite(d.getTime()) || d.toISOString() !== s) return invalid();
  return s;
}
function rate(value: unknown, numerator: number, denominator: number): number | null {
  if (!denominator) { if (value !== null) return invalid(); return null; }
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100 || Math.abs(value - numerator / denominator * 100) > 1e-7) return invalid();
  return value;
}
function counts(value: unknown) {
  const o = object(value);
  const result = { total:count(o.total), pending:count(o.pending), running:count(o.running), completed:count(o.completed), failed:count(o.failed) };
  if (statusKeys.reduce((sum,k)=>sum+result[k],0) !== result.total) return invalid();
  return result;
}
function workflowList(value: unknown, start: string, end: string, failing: boolean) {
  if (!Array.isArray(value) || value.length > 5) return invalid();
  const ids = new Set<string>();
  return value.map(item=>{
    const o = object(item);
    const id = text(o.id), name = text(o.name), total = count(o.total), failed = count(o.failed);
    const lastRunAt = iso(o.lastRunAt), lastFailureAt = o.lastFailureAt === null ? null : iso(o.lastFailureAt);
    if (ids.has(id) || !total || failed > total || (failing && !failed) || lastRunAt < start || lastRunAt >= end || (failed === 0) !== (lastFailureAt === null) || (lastFailureAt !== null && (lastFailureAt < start || lastFailureAt > lastRunAt))) return invalid();
    ids.add(id); return {id,name,total,failed,lastRunAt,lastFailureAt};
  });
}
export function readAnalytics(value: unknown, expected: AnalyticsRange) {
  const o = object(value);
  if (o.range !== expected || o.timezone !== 'UTC') return invalid();
  const w = object(o.window), start = iso(w.start), end = iso(w.end);
  const days = Number(expected.slice(0,-1));
  if (!ANALYTICS_RANGES.includes(expected) || !start.endsWith('T00:00:00.000Z') || Date.parse(end.slice(0,10)) - Date.parse(start) !== (days-1)*86400000 || end < start) return invalid();
  const i = object(o.inventory), inventory = {apis:count(i.apis),workflows:count(i.workflows)};
  const e = object(o.executions), c = counts(e), finished = count(e.finished), durationSampleCount = count(e.durationSampleCount);
  if (finished !== c.completed+c.failed || durationSampleCount > finished) return invalid();
  const averageDurationMs = e.averageDurationMs === null ? null : count(e.averageDurationMs);
  if ((durationSampleCount === 0) !== (averageDurationMs === null)) return invalid();
  const executions = {...c,finished,durationSampleCount,averageDurationMs,successRatePct:rate(e.successRatePct,c.completed,finished)};
  if (!Array.isArray(o.dailyActivity) || o.dailyActivity.length !== days) return invalid();
  const dailyActivity = o.dailyActivity.map((item,index)=>{
    const d = object(item), day = new Date(Date.parse(start)+index*86400000).toISOString().slice(0,10);
    if (d.day !== day) return invalid(); return {day,...counts(d)};
  });
  for(const k of statusKeys) if(dailyActivity.reduce((sum,d)=>sum+d[k],0)!==c[k]) return invalid();
  const r = object(o.retry);
  const rc = Object.fromEntries(retryKeys.map(k=>[k,count(r[k])])) as Record<typeof retryKeys[number],number>;
  if (rc.eligibleSteps !== rc.recordedSteps+rc.unavailableSteps+rc.invalidSteps || rc.attempts !== rc.recordedSteps+rc.retries || rc.retriedSteps > rc.recordedSteps || rc.retriedSteps > rc.retries || rc.recoveredSteps+rc.failedStepsWithRetries > rc.retriedSteps || rc.openHistorySteps+rc.terminalFailureSteps > rc.recordedSteps) return invalid();
  return {range:expected,timezone:'UTC' as const,window:{start,end},inventory,executions,dailyActivity,retry:{...rc,coveragePct:rate(r.coveragePct,rc.recordedSteps,rc.eligibleSteps)},recentWorkflows:workflowList(o.recentWorkflows,start,end,false),failingWorkflows:workflowList(o.failingWorkflows,start,end,true)};
}
export type AnalyticsSummary = ReturnType<typeof readAnalytics>;
export function readProfile(value: unknown) {
  const o = object(value), u = object(o.user), w = object(o.workspace);
  return { user:{name:text(u.name),email:text(u.email)}, workspace:{name:text(w.name),role:text(w.role),slug:text(w.slug)} };
}
export class AnalyticsRequestError extends Error {
  status: number;
  constructor(status: number) { super(status === 401 ? 'Session expired.' : status === 403 ? 'You do not have access to workspace analytics.' : 'Unable to load dashboard.'); this.status=status; }
}
export async function loadAnalytics(baseUrl: string | undefined, token: string, range: AnalyticsRange, signal: AbortSignal, request: typeof fetch = fetch) {
  if (!token) throw new AnalyticsRequestError(401);
  if (!baseUrl) throw new Error('API URL is not configured.');
  const get = (path: string) => request(`${baseUrl.replace(/\/$/,'')}${path}`, {headers:{Authorization:`Bearer ${token}`},cache:'no-store',redirect:'error',signal});
  const [profile,summary] = await Promise.all([get('/auth/me'),get(`/observability/summary?range=${range}`)]);
  if (profile.status === 401 || summary.status === 401) throw new AnalyticsRequestError(401);
  if (!profile.ok || !summary.ok) throw new AnalyticsRequestError(profile.status===403 || summary.status===403 ? 403 : 500);
  return {profile:readProfile(await profile.json()),summary:readAnalytics(await summary.json(),range)};
}
export function formatRate(value: number | null): string { return value === null ? '—' : `${new Intl.NumberFormat('en-US',{maximumFractionDigits:1}).format(value)}%`; }
export function formatDuration(value: number | null): string { return value === null ? '—' : value < 1000 ? `${value} ms` : `${(value/1000).toFixed(2)} s`; }
export function formatUtc(value: string): string { return new Intl.DateTimeFormat('en-US',{dateStyle:'medium',timeStyle:'short',timeZone:'UTC'}).format(new Date(value))+' UTC'; }
