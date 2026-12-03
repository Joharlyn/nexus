# Analytics backend — phase 4.2

Status: Phase 4.2 validated by operator on 2026-12-03: API build passed, 22 new unit/HTTP tests passed, 160 default API tests passed, 3 isolated PostgreSQL tests passed separately after all six migrations were applied. Total API 163; accumulated project 624 (other packages previously tested). Phase 4.3 extends this historical contract; see OBSERVABILITY_RETRY_ANALYTICS.md. Baseline: `12c19bd` (phase 4.1 + continuity docs), user-reported 138 API tests passing before this change.

## HTTP contract

`GET /observability/summary?range=7d` requires JWT. Omitted range defaults to `7d`; allowed values are `7d`, `30d`, `90d`. Unknown query keys, malformed or repeated ranges return 400. Missing/invalid JWT or absent subject returns 401; no workspace membership returns 403. Both OWNER and MEMBER may read the current workspace, resolved with the existing `findFirst` membership policy. No client workspace selector. Successful responses use `Cache-Control: no-store`.

Response fields: `range`, `timezone: 'UTC'`, `window: { start, end }` (ISO strings, inclusive/exclusive), `inventory: { apis, workflows }`, `executions` (exact `ExecutionMetrics` contract), and `dailyActivity` (array of `DailyActivity`). No retry fields, recent-workflow lists or frontend changes in 4.2. No credential identifiers, URLs, request/response payloads, raw errors or SQL diagnostics in responses.

## Read strategy

Membership, inventory and daily aggregate are read within one Prisma interactive transaction at PostgreSQL Repeatable Read. The clock is captured once; inventory is current, independent of the execution cohort. The query selects day, status, count and valid terminal duration sum/count; it does not load per-run JSON. The schema uses TIMESTAMP(3) without time zone, with UTC storage; ISO bounds are explicitly converted to UTC timestamp without time zone. Grouped rows are limited to at most four states per selected day (360 for 90d). The database may still scan many rows; this is not a benchmark or a guarantee of query latency. No index or migration is introduced. BigInt values are checked before conversion; invalid or out-of-range aggregates fail closed. The phase 4.1 pure functions produce metrics and daily buckets. Negative duration values are treated as invalid samples (excluded), as distinct from measured zero. Deleted workflows' surviving runs are counted.

## Validation

- `pnpm --dir apps/api build`
- `pnpm --dir apps/api test --runInBand observability.service.spec.ts observability.controller.spec.ts`
- `pnpm --dir apps/api test --runInBand`
- The PostgreSQL suite `observability.postgres.spec.ts` is deliberately skipped unless `NEXUS_ANALYTICS_TEST_DATABASE_URL` is set. Never point it at the application DB. It requires a disposable database named `nexus_analytics_test` with existing migrations applied. Use a separate container with a synthetic password, not the Nexus DB or secrets. Run `pnpm --dir apps/api test --runInBand observability.postgres.spec.ts` with this URL. The suite inserts synthetic records and does not delete them itself; dispose of the isolated test container afterwards.

Coverage includes JWT, module wiring, invalid/repeated query keys, missing membership, owner/member reads, tenant isolation, boundary dates, zero-filled days, weighted durations and null/zero samples, deleted workflow rows, response projection, and safe count conversion. Mocked unit/HTTP tests do not establish real database isolation. Do not claim completion until both default and dedicated PostgreSQL runs pass. No performance claim or independent execution is made by this document.
