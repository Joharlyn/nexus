import { BadRequestException, ForbiddenException, Injectable, InternalServerErrorException, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AnalyticsRangeError, buildDailyActivity, createAnalyticsWindow, parseAnalyticsRange, summarizeExecutionMetrics } from './analytics-metrics';
import type { AnalyticsExecutionStatus, ExecutionAggregate } from './analytics-metrics';
import { accumulateRetryStep, emptyRetryCounts, finishRetryMetrics, MAX_RETRY_HISTORY_BYTES, RETRY_PAGE_SIZE } from './analytics-retry-metrics';
import type { RetryAnalyticsStep } from './analytics-retry-metrics';

type RetryRow = RetryAnalyticsStep & { id: string };

type WorkflowRow = { section: string; id: string; name: string; total: bigint; failed: bigint; lastRunAt: string; lastFailureAt: string | null };

type DailyRow = {
  day: string;
  status: AnalyticsExecutionStatus;
  count: bigint;
  durationCount: bigint;
  durationSumMs: bigint | null;
};

function safeCount(value: bigint | number): number {
  if (typeof value !== 'bigint' && typeof value !== 'number') throw new Error('Invalid analytics aggregate.');
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 0) throw new Error('Invalid analytics aggregate.');
  return n;
}

@Injectable()
export class ObservabilityService {
  constructor(private readonly prisma: PrismaService) {}

  async getSummary(userId: string, rawRange: unknown, now = new Date()) {
    if (typeof userId !== 'string' || !userId.trim()) {
      throw new UnauthorizedException('Authentication required.');
    }
    let range;
    try { range = parseAnalyticsRange(rawRange); }
    catch (error) {
      if (error instanceof AnalyticsRangeError) throw new BadRequestException(error.message);
      throw error;
    }
    const window = createAnalyticsWindow(range, now);
    const summary = await this.prisma.$transaction(async (tx) => {
      const membership = await tx.workspaceMember.findFirst({
        where: { userId }, select: { workspaceId: true, role: true },
      });
      if (!membership) return null;
      const workspaceId = membership.workspaceId;
      const apis = await tx.api.count({ where: { workspaceId } });
      const workflows = await tx.workflow.count({ where: { workspaceId } });

      // Prisma's DateTime columns here are TIMESTAMP(3) without time zone,
      // stored as UTC. Explicit UTC bounds avoid session time-zone conversion.
      // One result per UTC day/status; no execution JSON is selected.
      const rows = await tx.$queryRaw<DailyRow[]>`
        SELECT to_char("createdAt", 'YYYY-MM-DD') AS day,
               "status"::text AS status,
               count(*) AS count,
               count("durationMs") FILTER (WHERE "status" IN ('COMPLETED', 'FAILED') AND "durationMs" >= 0) AS "durationCount",
               sum("durationMs") FILTER (WHERE "status" IN ('COMPLETED', 'FAILED') AND "durationMs" >= 0) AS "durationSumMs"
        FROM "WorkflowExecution"
        WHERE "workspaceId" = ${workspaceId}
          AND "createdAt" >= (${window.start.toISOString()}::timestamptz AT TIME ZONE 'UTC')
          AND "createdAt" < (${window.end.toISOString()}::timestamptz AT TIME ZONE 'UTC')
        GROUP BY 1, 2
      `;
      const dailyRows = rows.map(row => ({ day: row.day, status: row.status, count: safeCount(row.count) }));
      const activity = buildDailyActivity(window, dailyRows);
      const grouped = new Map<AnalyticsExecutionStatus, ExecutionAggregate>();
      for (const row of rows) {
        const previous = grouped.get(row.status) ?? { status: row.status, count: 0, durationCount: 0, durationSumMs: null };
        const durationCount = safeCount(row.durationCount);
        const durationSumMs = row.durationSumMs === null ? null : safeCount(row.durationSumMs);
        if (durationCount > safeCount(row.count) || (durationCount === 0) !== (durationSumMs === null)) {
          throw new Error('Invalid analytics duration aggregate.');
        }
        grouped.set(row.status, {
          status: row.status,
          count: safeCount(previous.count + safeCount(row.count)),
          durationCount: safeCount(previous.durationCount + durationCount),
          durationSumMs: previous.durationSumMs === null && durationSumMs === null
            ? null : safeCount((previous.durationSumMs ?? 0) + (durationSumMs ?? 0)),
        });
      }
      // Read a bounded page of eligible step histories at a time. Scope by the
      // parent execution cohort, not by step timestamps or the workflow's current existence.
      const retryCounts = emptyRetryCounts();
      let cursor: string | null = null;
      for (;;) {
        const page: RetryRow[] = await tx.$queryRaw<RetryRow[]>`
          SELECT s."id", s."nodeType", s."status"::text AS status,
                 CASE WHEN octet_length(s."retryAttempts"::text) > ${MAX_RETRY_HISTORY_BYTES}
                      THEN NULL ELSE s."retryAttempts" END AS "retryAttempts",
                 COALESCE(octet_length(s."retryAttempts"::text) > ${MAX_RETRY_HISTORY_BYTES}, false) AS oversized
          FROM "WorkflowExecutionStep" s
          JOIN "WorkflowExecution" e ON e."id" = s."executionId"
          WHERE e."workspaceId" = ${workspaceId}
            AND e."createdAt" >= (${window.start.toISOString()}::timestamptz AT TIME ZONE 'UTC')
            AND e."createdAt" < (${window.end.toISOString()}::timestamptz AT TIME ZONE 'UTC')
            AND s."nodeType" = 'httpRequest'
            AND s."status" IN ('RUNNING','SUCCESS','FAILED')
            AND (${cursor}::text IS NULL OR s."id" > ${cursor}::text)
          ORDER BY s."id" ASC
          LIMIT ${RETRY_PAGE_SIZE}
        `;
        if (page.length > RETRY_PAGE_SIZE) throw new Error('Invalid retry analytics page.');
        for (const step of page) accumulateRetryStep(retryCounts, step);
        if (page.length < RETRY_PAGE_SIZE) break;
        const lastId = page[page.length - 1].id;
        if (typeof lastId !== 'string' || lastId === cursor) throw new Error('Invalid retry analytics cursor.');
        cursor = lastId;
      }
      // Only current workflows, joined on both identity and workspace. Deleted
      // workflow runs still contribute to overall metrics, not these lists.
      const workflowRows = await tx.$queryRaw<WorkflowRow[]>`
        WITH grouped AS (
          SELECT w."id", w."name", count(*) AS total,
                 count(*) FILTER (WHERE e."status" = 'FAILED') AS failed,
                 max(e."createdAt") AS "lastRunAt",
                 max(e."createdAt") FILTER (WHERE e."status" = 'FAILED') AS "lastFailureAt"
          FROM "WorkflowExecution" e
          JOIN "Workflow" w ON w."id" = e."workflowId" AND w."workspaceId" = e."workspaceId"
          WHERE e."workspaceId" = ${workspaceId}
            AND e."createdAt" >= (${window.start.toISOString()}::timestamptz AT TIME ZONE 'UTC')
            AND e."createdAt" < (${window.end.toISOString()}::timestamptz AT TIME ZONE 'UTC')
          GROUP BY w."id", w."name"
        ), recent AS (
          SELECT *, row_number() OVER (ORDER BY "lastRunAt" DESC, id ASC) AS position
          FROM grouped ORDER BY "lastRunAt" DESC, id ASC LIMIT 5
        ), failing AS (
          SELECT *, row_number() OVER (ORDER BY failed DESC, "lastFailureAt" DESC, id ASC) AS position
          FROM grouped WHERE failed > 0 ORDER BY failed DESC, "lastFailureAt" DESC, id ASC LIMIT 5
        ), combined AS (
          SELECT 'recent' AS section, * FROM recent
          UNION ALL SELECT 'failing' AS section, * FROM failing
        )
        SELECT section, id, name, total, failed,
               to_char("lastRunAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "lastRunAt",
               to_char("lastFailureAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "lastFailureAt"
        FROM combined ORDER BY section, position
      `;
      const workflowSummary = workflowRows.map(row => ({
        section: row.section,
        id: row.id, name: row.name, total: safeCount(row.total), failed: safeCount(row.failed),
        lastRunAt: row.lastRunAt, lastFailureAt: row.lastFailureAt,
      }));
      const list = (section: string) => workflowSummary.filter(row => row.section === section)
        .map(({ id, name, total, failed, lastRunAt, lastFailureAt }) => ({ id, name, total, failed, lastRunAt, lastFailureAt }));
      return {
        range, timezone: 'UTC' as const,
        window: { start: window.start.toISOString(), end: window.end.toISOString() },
        inventory: { apis: safeCount(apis), workflows: safeCount(workflows) },
        executions: summarizeExecutionMetrics([...grouped.values()]),
        dailyActivity: activity,
        retry: finishRetryMetrics(retryCounts),
        recentWorkflows: list('recent'), failingWorkflows: list('failing'),
      };
    }, { isolationLevel: 'RepeatableRead' }).catch(() => {
      // Do not expose SQL diagnostics, payloads or database details to clients.
      throw new InternalServerErrorException('Analytics summary could not be loaded.');
    });
    if (!summary) throw new ForbiddenException('The authenticated user does not belong to a workspace.');
    return summary;
  }
}
