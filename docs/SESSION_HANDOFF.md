# Nexus — Session handoff

## Current checkpoint — Phase 5.2 regression and core browser smoke validated; publication pending

Updated 2026-12-03. Last confirmed published HEAD `49bbcf3` on `main` (Phase 5.1/5.1.1 audit and dependency remediation), clean working tree and push confirmed by operator. Verify actual `git status` and `git log -1 --oneline` at next session. Do not infer a new hash. See OBSERVABILITY_ANALYTICS_VALIDATION.md and DEPENDENCY_SECURITY_VALIDATION.md for detailed evidence and limitations.

- 4.1: pure metrics contract, 15 new tests, 138 API tests at baseline.
- 4.2: authenticated workspace summary, 22 unit/HTTP and 3 isolated PostgreSQL tests; 163 API tests. Six existing migrations applied successfully to isolated DB.
- 4.3: retry/recovery and coverage; 174 API tests including PostgreSQL.
- 4.4: Dashboard with real data, bounded recent/failing lists, native UTC chart, manual refresh, error/401 handling; 175 API and 62 web tests, 15/15 planned acceptance checks.
- 4.5: fresh 648/648 tests (396 engine, 175 API, 62 web, 9 database, 6 worker), 5/5 builds, no failures or skips. Independent read-only SQL matched all 21 execution metric values for 7d/30d/90d. No runtime changes in 4.5. Git review and publication confirmed in 76587ae.
- Prior Entregable 6 dated 2026-12-02 documented Phase 3.7 and hotfix; Phase 3.8 subsequently reported complete (584 tests, 5 builds, checkpoint 73b67e2). Preserve submitted historical report; original functional evidence still to retrieve if needed.
- Full audit snapshot had two missing safe environment templates; operator later supplied both separately. Do not request real secrets. Full previous conversation and full institutional guide are not guaranteed available.

- 5.1: static audit, read-only Redis diagnostic, lint and dependency baselines obtained. Historical PENDING record had no corresponding job in inspected Redis queue. Cause unknown; absent job is not proof it was never enqueued.
- 5.1.1: Next.js 16.4.5, Prisma 7.10.1, NestJS core 12.6.3, eight scoped overrides and Mau removal; production audit 21 → 0, full audit 36 → 4 moderate. Final frozen install, 5/5 builds, 648/648 tests, API coverage and browser smoke passed. See DEPENDENCY_SECURITY_VALIDATION.md. Full audit and ESLint are not clean; residual issues assigned to Phase 5.5. Published checkpoint `49bbcf3` confirmed by operator.

## Next action

Phase 5.2: atomic claim, transactional enqueue compensation, bounded producer, isolated Redis failure/recovery, explicit PENDING/RUNNING reconciliation and real process-termination integration implemented and validated. Fresh 700/700 tests (402 engine, 190 API, 62 web, 9 database, 32 worker, 5 reliability integrations), 5/5 builds; frozen lockfile, Prisma valid/generated. API Jest coverage 73.67% statements, 70.10% branches, 75.89% functions, 73.41% lines. Production audit zero known advisories; full audit four moderate and lint debt unchanged (API 1 warning; web 23 errors/2 warnings). See EXECUTION_RELIABILITY.md for complete evidence, reproducible integration prerequisites and limitations. Core smoke passed: historical FAILED/3 SKIPPED with no-replay diagnostic; new Customer Sync COMPLETED/3 successful, 664 ms, 1 HTTP attempt, 0 retries; 7d dashboard matches expected. Final global list totals 78/56/22/0 are projected, not captured; operator to verify. Commit and push Phase 5.2 after review; do not invent hash. Then Phase 5.3 Security Hardening: inspect current source and design outbound destination policy first, response limits, auth/config and safe diagnostics. No arbitrary outbound execution for untrusted users until addressed. Keep thesis/user manual in parallel.

Historical orphan `cmwmhmx300000msv9poqrv745`: PENDING since 2026-11-18 19:02:03.516 UTC, absent job observed; cause unknown. Explicitly reconciled 2026-12-03 at 18:49:05.374 UTC and verified FAILED/3 SKIPPED, original creation and null start preserved. UI confirms no replay. Do not delete or requeue. Latest verified 7d dashboard 49 total/34 complete/15 failed/0 active, 69.4% success, 632 ms, 64 attempts/14 retries/6 recovered, coverage 50/80 (62.5%). Global projected 78/56/22/0 only. 90d chart usability deferred. Settings placeholder. Reconciliation requires stopped producers/workers; no automatic replay, outbox or exactly-once guarantees. Developer QA is not independent user evaluation or production certification.

## Reproducibility checklist


- Use existing pnpm lockfile and project scripts. Root package manager declared pnpm 12.8.1. Restore safe template files from local repo; do not copy secrets into documentation.
- Start PostgreSQL/Redis via pnpm infra:up; verify pnpm infra:status. Prisma config is apps/api/prisma7.config.ts and generator output is packages/database/src/generated/prisma. Confirm CLI config flag/path before using migrate/generate on a fresh installation; use an isolated test DB for integration scenarios.
- Build shared database and engine packages before dependent apps. Actual package scripts: pnpm --filter @nexus/database build; pnpm --filter @nexus/execution-engine build; pnpm --dir apps/api build; pnpm --filter @nexus/worker build; pnpm --dir apps/web build.
- API: pnpm --dir apps/api test --runInBand; additional .cjs suites exist under packages/execution-engine/tests, packages/database/tests, apps/web/tests and apps/worker/tests. Confirm prerequisites and run with Node test runner after relevant builds. Existing API e2e spec only covers root route.
- Reliability integration tests: use isolated PostgreSQL 55432 and disposable labeled Redis 56379; NEXUS_ANALYTICS_TEST_DATABASE_URL and NEXUS_QUEUE_FAILURE_TEST=1; run queue-failure integration first with empty Redis, then other four tests sequentially. See EXECUTION_RELIABILITY.md. Never stop ordinary Redis for tests.
- Configuration variable names observed: DATABASE_URL, JWT_SECRET, REDIS_HOST, REDIS_PORT, PORT, NEXT_PUBLIC_API_URL, NEXUS_CREDENTIAL_MASTER_KEY, NEXUS_ALLOW_CREDENTIAL_LOCAL_TEST_HTTP, NODE_ENV. Values are environment-specific. Never expose real master keys or tokens; local HTTP credential opt-in is development-only.

## Next-session instruction

Read this file, PROJECT_CONTEXT.md, ACADEMIC_TRACEABILITY.md, EXECUTION_RELIABILITY.md and TECHNICAL_AUDIT_PHASE5.md, then inspect actual code and Git status. Do not repeat completed Analytics phases unless a regression or changed requirement warrants it. Preserve original reports and distinguish observed validation from unverified claims.
