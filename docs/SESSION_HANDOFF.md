# Nexus — Session handoff

## Current checkpoint — Phase 4.5 technical acceptance complete

Updated 2026-12-03. Last confirmed published HEAD `12c19bd` on `main` (Phase 4.1 and continuity docs). Phase 4.2–4.5 validated; consolidated commit/push not yet confirmed. Verify actual `git status` and `git log -1 --oneline` at next session. Do not infer a new hash. See OBSERVABILITY_ANALYTICS_VALIDATION.md for detailed evidence and limitations.

- 4.1: pure metrics contract, 15 new tests, 138 API tests at baseline.
- 4.2: authenticated workspace summary, 22 unit/HTTP and 3 isolated PostgreSQL tests; 163 API tests. Six existing migrations applied successfully to isolated DB.
- 4.3: retry/recovery and coverage; 174 API tests including PostgreSQL.
- 4.4: Dashboard with real data, bounded recent/failing lists, native UTC chart, manual refresh, error/401 handling; 175 API and 62 web tests, 15/15 planned acceptance checks.
- 4.5: fresh 648/648 tests (396 engine, 175 API, 62 web, 9 database, 6 worker), 5/5 builds, no failures or skips. Independent read-only SQL matched all 21 execution metric values for 7d/30d/90d. No runtime changes in 4.5. Git review and publication pending.
- Prior Entregable 6 dated 2026-12-02 documented Phase 3.7 and hotfix; Phase 3.8 subsequently reported complete (584 tests, 5 builds, checkpoint 73b67e2). Preserve submitted historical report; original functional evidence still to retrieve if needed.
- Full audit snapshot had two missing safe environment templates; operator later supplied both separately. Do not request real secrets. Full previous conversation and full institutional guide are not guaranteed available.

## Next action

Review staged phase changes, commit and push; record confirmed new hash in session context. Then review original scope and release gates in ACADEMIC_TRACEABILITY.md. Discuss next phase before writing code: standalone endpoint testing, registration UX, Settings placeholder, workflow version lifecycle, deployment/OpenAPI/CI commitments, execution reliability, final UI/UX and QA. These are review items, not automatically approved implementation scope. Continue Trabajo de Grado and user manual in parallel. Keep historical ROADMAP.md until deliberate revision.

Known pending execution: Customer Sync Workflow, PENDING since 2026-11-18 19:02:03.516 UTC; null startedAt/finishedAt. Cause unknown; queue state not checked. Do not delete, requeue or modify manually. 90d chart usability improvement deferred to visual redesign. Developer QA not equivalent to user evaluation or production certification.

## Reproducibility checklist


- Use existing pnpm lockfile and project scripts. Root package manager declared pnpm 12.8.1. Restore safe template files from local repo; do not copy secrets into documentation.
- Start PostgreSQL/Redis via pnpm infra:up; verify pnpm infra:status. Prisma config is apps/api/prisma7.config.ts and generator output is packages/database/src/generated/prisma. Confirm CLI config flag/path before using migrate/generate on a fresh installation; use an isolated test DB for integration scenarios.
- Build shared database and engine packages before dependent apps. Actual package scripts: pnpm --filter @nexus/database build; pnpm --filter @nexus/execution-engine build; pnpm --dir apps/api build; pnpm --filter @nexus/worker build; pnpm --dir apps/web build.
- API: pnpm --dir apps/api test --runInBand; additional .cjs suites exist under packages/execution-engine/tests, packages/database/tests, apps/web/tests and apps/worker/tests. Confirm prerequisites and run with Node test runner after relevant builds. Existing API e2e spec only covers root route.
- Configuration variable names observed: DATABASE_URL, JWT_SECRET, REDIS_HOST, REDIS_PORT, PORT, NEXT_PUBLIC_API_URL, NEXUS_CREDENTIAL_MASTER_KEY, NEXUS_ALLOW_CREDENTIAL_LOCAL_TEST_HTTP, NODE_ENV. Values are environment-specific. Never expose real master keys or tokens; local HTTP credential opt-in is development-only.

## Next-session instruction

Read this file, PROJECT_CONTEXT.md, ACADEMIC_TRACEABILITY.md and OBSERVABILITY_ANALYTICS_VALIDATION.md, then inspect actual code and Git status. Do not repeat completed Analytics phases unless a regression or changed requirement warrants it. Preserve original reports and distinguish observed validation from unverified claims.
