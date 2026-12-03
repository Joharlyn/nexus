# Observability & Analytics — Phase 4.5 validation

Date: 2026-12-03 (UTC). Entregable 7, Phase 4. Operator-reported terminal output and local browser evidence, reviewed in the development conversation. Baseline published commit: `12c19bd`. The validation passed; the consolidated Git checkpoint is pending until the operator confirms commit and push. No runtime code, dependency or migration change in this documentation phase.

## Automated regression

All five builds completed: `@nexus/database`, `@nexus/execution-engine`, API, `@nexus/worker`, web. Next.js production build and TypeScript completed; 11/11 static pages generated. Fresh full regression on the same date:

| Component | Passed | Failed | Skipped |
|---|---:|---:|---:|
| Execution engine | 396 | 0 | 0 |
| Database | 9 | 0 | 0 |
| Worker | 6 | 0 | 0 |
| Web | 62 | 0 | 0 |
| API | 175 | 0 | 0 |
| Total | 648 | 0 | 0 |

API: 17/17 suites including real PostgreSQL integration. Six existing migrations were deployed to disposable `nexus_analytics_test` on port 55432 in Phase 4.2. Dedicated test URL enabled for the final run; never use the development DB for this suite. 64 additional tests compared with the reported 584-test Phase 3.8 baseline (52 API, 12 web). No new migrations. Build and test evidence is from the operator's environment, not an independent rerun by the assistant.

Reproduction: from root, build `pnpm --filter @nexus/database build`, `pnpm --filter @nexus/execution-engine build`, `pnpm --dir apps/api build`, `pnpm --filter @nexus/worker build`, `pnpm --dir apps/web build`. Run `node --test packages/execution-engine/tests/*.test.cjs`, `node --test packages/database/tests/*.test.cjs`, `node --test apps/worker/tests/*.test.cjs`, `node --test apps/web/tests/*.test.cjs`. Run `pnpm --dir apps/api test --runInBand` with `NEXUS_ANALYTICS_TEST_DATABASE_URL` set only to the isolated migrated test DB, and restore the variable afterward.

## Browser acceptance evidence

All 15 planned checks completed: API/web builds, web/API tests, PostgreSQL integration, populated dashboard, three ranges, internal execution/retry consistency, refresh after a new run, workflow link navigation, empty workspace, rapid range changes, connection error/recovery and invalid-session handling.

- 7d before new run: 46 total, 31 completed, 15 failed, 67.4% success, 637 ms; 61 recorded attempts, 14 retries, 6 recovered steps, 47/77 valid histories (61.0%). Daily counts Dec 2: 11 (8 completed, 3 failed); Dec 3: 35 (23 completed, 12 failed).
- After successful Customer Sync run and refresh: 47 total, 32 completed, 15 failed, 68.1%, 633 ms; 62 attempts, 14 retries, 6 recovered steps, 48/78 histories (61.5%), 30 unavailable, 0 invalid. Dec 3: 36 runs. Customer Sync moved to first place with 4 runs in 7d; operator confirmed link opened editor.
- 90d final: 76 total, 54 completed, 21 failed, 1 pending, 72%, 626 ms; 62 attempts, 14 retries, 6 recovered steps, 48/122 histories (39.3%), 74 unavailable, 0 invalid. Both 30d and 90d had identical execution totals in the independent SQL check. Inventory 4 APIs and 12 workflows across ranges. Eight retried steps, six recovered and two failed after retry: 75% observed recovery in this sample only, not proof of causality or production reliability.
- Rapid range changes ended with correct 90d data; screenshot does not prove response arrival ordering or cancellation under all races.
- Offline simulated using browser DevTools: profile and summary requests failed; generic message and Try again displayed, no fake metrics. Restored network and retried: both 200, data restored without losing session. Observed response times are not benchmarks.
- Synthetic new account/workspace: zero APIs/workflows/executions, no eligible HTTP steps, unavailable rate/duration/attempt metrics shown as em dash; no recent/failing workflows. API Registry, Credentials, Workflows, Executions and Dashboard showed no other workspace data. This is complementary evidence, not a comprehensive security audit.
- Invalid token: profile and summary returned 401, login page displayed, `localStorage.getItem('nexus_access_token')` returned null. This verifies rejection handling, not expiry of a valid JWT over time.

## Independent SQL verification

Read-only SQL against the development DB (workspace scoped, UTC creation cohort, inclusive start/exclusive current time, terminal success rate and valid nonnegative terminal duration samples) independently returned the following. All 21 displayed execution metrics matched the browser evidence.

| Days | Total | Completed | Failed | Pending | Running | Success % | Mean ms |
|---|---:|---:|---:|---:|---:|---:|---:|
| 7 | 47 | 32 | 15 | 0 | 0 | 68.1 | 633 |
| 30 | 76 | 54 | 21 | 1 | 0 | 72.0 | 626 |
| 90 | 76 | 54 | 21 | 1 | 0 | 72.0 | 626 |

This query did not independently recompute retry aggregates or workflow rankings. Those are covered by targeted/integration tests and browser checks.

## Known findings and deferred work

- One historical Customer Sync Workflow execution remains PENDING: `cmwmhmx300000msv9poqrv745`, created and last updated 2026-11-18 19:02:03.516 (UTC storage convention), startedAt and finishedAt null. A read-only query identified it. Cause and present Redis job state are unknown; investigate queue/persistence reconciliation during final execution review. Do not delete, change state or requeue without a safe, explicit plan. Analytics correctly includes the persisted pending state in the relevant cohort. This is not proof that the worker never performed side effects.
- Dashboard 90d chart starts at oldest dates with horizontal scrolling; improve initial view, density and styling during visual redesign. Settings remains a placeholder. No dedicated registration UI or standalone endpoint test yet; review original scope before expansion. No production load benchmark, full SSRF/egress review, or complete user evaluation established by these checks.
- Test account and disposable database contain synthetic fixtures; no deletion was performed in this phase. Keep or stop dedicated container as needed; never remove the main development DB. Do not store credentials/tokens in evidence.
- Academic evidence: retain operator terminal log, SQL outputs, before/after dashboard, range selections, empty workspace, network recovery and 401 screenshots locally for final report/appendix. These raw files are not embedded in this documentation patch. Distinguish intentionally induced failures from normal usage; developer QA is not independent user research.

## Checkpoint and next step

Phase 4.1–4.5 technical acceptance complete, pending final Git review and publication. Stage only intended phase files; inspect staged diff and whitespace checks before commit/push. After confirmation, review remaining original scope and release risks using ACADEMIC_TRACEABILITY.md; agree on next phase before implementing. Do not silently renumber or expand the roadmap. UI/UX redesign and thesis/manual remain separate workstreams.
