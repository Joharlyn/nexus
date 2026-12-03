import type { PrismaService } from '../prisma/prisma.service';
import { ObservabilityService } from './observability.service';
import { RETRY_PAGE_SIZE } from './analytics-retry-metrics';

const validHistory = [{attempt:1,startedAtMs:1000,finishedAtMs:1010,durationMs:10,outcome:'success',stopReason:'success'}];
type RetryRow = {id:string;nodeType:string;status:string;retryAttempts:unknown;oversized:boolean};
const retryRow = (id:string,retryAttempts:unknown=validHistory): RetryRow => ({id,nodeType:'httpRequest',status:'SUCCESS',retryAttempts,oversized:false});

const now = new Date('2026-12-03T05:00:00.000Z');
const row = (day: string, status: string, count: bigint, durationCount = 0n, durationSumMs: bigint | null = null) =>
  ({ day, status, count, durationCount, durationSumMs });

function fixture(role = 'OWNER', rows: ReturnType<typeof row>[] = [], retryPages: RetryRow[][] = []) {
  const tx = {
    workspaceMember: { findFirst: jest.fn(async (_args: unknown): Promise<{ workspaceId: string; role: string } | null> => ({ workspaceId: 'ws-a', role })) },
    api: { count: jest.fn(async (_args: unknown) => 2) },
    workflow: { count: jest.fn(async (_args: unknown) => 3) },
    $queryRaw: jest.fn(async (sql: TemplateStringsArray, ..._values: unknown[]): Promise<ReturnType<typeof row>[] | RetryRow[]> => sql.join('').includes('WITH grouped AS') ? [] : sql.join('').includes('WorkflowExecutionStep') ? (retryPages.shift() ?? []) : rows),
  };
  const db = { $transaction: jest.fn(async (callback: (value: typeof tx) => unknown, _options: unknown) => callback(tx)) };
  return { tx, db, service: new ObservabilityService(db as unknown as PrismaService) };
}

describe('ObservabilityService', () => {
  test('reads one authorized workspace and uses a repeatable-read snapshot and parameterized UTC bounds', async () => {
    const { tx, db, service } = fixture('MEMBER');
    const result = await service.getSummary('user-a', undefined, now);
    expect(db.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: 'RepeatableRead' });
    expect(tx.workspaceMember.findFirst).toHaveBeenCalledWith({ where: { userId: 'user-a' }, select: { workspaceId: true, role: true } });
    expect(tx.api.count).toHaveBeenCalledWith({ where: { workspaceId: 'ws-a' } });
    expect(tx.workflow.count).toHaveBeenCalledWith({ where: { workspaceId: 'ws-a' } });
    expect(tx.$queryRaw).toHaveBeenCalledTimes(3);
    expect(tx.$queryRaw.mock.calls[0].slice(1)).toEqual(['ws-a', '2026-11-27T00:00:00.000Z', now.toISOString()]);
    const sql = tx.$queryRaw.mock.calls[0][0].join('?');
    expect(sql).toContain('GROUP BY 1, 2');
    expect(sql).toContain('AT TIME ZONE');
    expect(sql).not.toMatch(/SELECT\s+\*|"definition"|"output"|"input"|"error"/i);
    expect(result.inventory).toEqual({ apis: 2, workflows: 3 });
    expect(result.executions).toEqual({total:0,pending:0,running:0,completed:0,failed:0,finished:0,successRatePct:null,averageDurationMs:null,durationSampleCount:0});
    expect(result.dailyActivity).toHaveLength(7);
    expect(result.dailyActivity.every(day => day.total === 0)).toBe(true);
    expect(result.retry).toMatchObject({eligibleSteps:0,attempts:0,coveragePct:null});
    expect(result.recentWorkflows).toEqual([]);
    expect(result.failingWorkflows).toEqual([]);
    const workflowSql = tx.$queryRaw.mock.calls[2][0].join('?');
    expect(workflowSql).toContain('w."workspaceId" = e."workspaceId"');
    expect(workflowSql.match(/LIMIT 5/g)).toHaveLength(2);
    expect(tx.$queryRaw.mock.calls[2].slice(1)).toEqual(['ws-a', '2026-11-27T00:00:00.000Z', now.toISOString()]);
    const retrySql = tx.$queryRaw.mock.calls[1][0].join('?');
    expect(retrySql).toContain('e."workspaceId"');
    expect(retrySql).toContain('octet_length');
    expect(retrySql).toContain('ORDER BY s."id" ASC');
    expect(retrySql).toContain('LIMIT');
    expect(retrySql).not.toMatch(/SELECT\s+\*|"definition"|"output"|"input"|"error"|"url"/i);
    expect(tx.$queryRaw.mock.calls[1].slice(1)).toEqual([16384,16384,'ws-a','2026-11-27T00:00:00.000Z',now.toISOString(),null,null,RETRY_PAGE_SIZE]);
  });
  test('combines groups across dates using weighted samples and zero fills', async () => {
    const { service } = fixture('OWNER', [row('2026-11-27','COMPLETED',2n,1n,0n),row('2026-11-28','COMPLETED',2n,2n,100n),row('2026-12-03','FAILED',1n,1n,300n),row('2026-12-03','RUNNING',1n),row('2026-12-03','PENDING',1n)]);
    const result = await service.getSummary('user-a','7d',now);
    expect(result.executions).toEqual({total:7,pending:1,running:1,completed:4,failed:1,finished:5,successRatePct:80,averageDurationMs:100,durationSampleCount:4});
    expect(result.dailyActivity[0].total).toBe(2);
    expect(result.dailyActivity[2].total).toBe(0);
    expect(result.dailyActivity[6].total).toBe(3);
    expect(JSON.parse(JSON.stringify(result))).toEqual(result);
  });
  test.each(['30d','90d'] as const)('returns %s calendar-day buckets', async range => {
    const { service } = fixture();
    expect((await service.getSummary('user-a',range,now)).dailyActivity).toHaveLength(Number(range.slice(0,-1)));
  });
  test.each(['', '7D', ['7d','30d'], null, {}])('rejects invalid range before database access: %p', async range => {
    const { service, db } = fixture();
    await expect(service.getSummary('user-a',range,now)).rejects.toMatchObject({status:400});
    expect(db.$transaction).not.toHaveBeenCalled();
  });
  test('rejects missing authenticated identity', async () => {
    const { service, db } = fixture();
    await expect(service.getSummary('',undefined,now)).rejects.toMatchObject({status:401});
    expect(db.$transaction).not.toHaveBeenCalled();
  });
  test('denies missing membership without querying inventory or executions', async () => {
    const { service, tx } = fixture();
    tx.workspaceMember.findFirst.mockResolvedValueOnce(null);
    await expect(service.getSummary('user-a',undefined,now)).rejects.toMatchObject({status:403});
    expect(tx.api.count).not.toHaveBeenCalled();
    expect(tx.workflow.count).not.toHaveBeenCalled();
    expect(tx.$queryRaw).not.toHaveBeenCalled();
  });
  test('rejects unsafe integer conversion', async () => {
    const { service } = fixture('OWNER',[row('2026-12-03','COMPLETED',9007199254740992n)]);
    await expect(service.getSummary('user-a',undefined,now)).rejects.toMatchObject({status:500});
  });
  test('accumulates bounded pages without double counting and advances the cursor', async()=>{
    const first = Array.from({length:RETRY_PAGE_SIZE},(_,i)=>retryRow(`id-${String(i).padStart(4,'0')}`));
    const {service,tx} = fixture('OWNER',[],[first,[retryRow('id-z',null)]]);
    const result = await service.getSummary('user-a','7d',now);
    expect(tx.$queryRaw).toHaveBeenCalledTimes(4);
    expect(tx.$queryRaw.mock.calls[2].slice(1)).toEqual([16384,16384,'ws-a','2026-11-27T00:00:00.000Z',now.toISOString(),first.at(-1)!.id,first.at(-1)!.id,RETRY_PAGE_SIZE]);
    expect(result.retry).toMatchObject({eligibleSteps:RETRY_PAGE_SIZE+1,recordedSteps:RETRY_PAGE_SIZE,unavailableSteps:1,attempts:RETRY_PAGE_SIZE,retries:0});
  });
  test('retry query errors do not return partial metrics or expose diagnostics',async()=>{
    const {service,tx} = fixture();
    tx.$queryRaw.mockResolvedValueOnce([]).mockRejectedValueOnce(new Error('synthetic-private-history'));
    await expect(service.getSummary('user-a','7d',now)).rejects.toMatchObject({status:500,message:'Analytics summary could not be loaded.'});
  });
  test('does not expose database error diagnostics', async () => {
    const { service, tx } = fixture();
    tx.$queryRaw.mockRejectedValueOnce(new Error('synthetic-secret-db-error'));
    await expect(service.getSummary('user-a',undefined,now)).rejects.toMatchObject({status:500,message:'Analytics summary could not be loaded.'});
  });
});
