# Retry and recovery analytics — Phase 4.3

Status: operator validated API build, 32/32 targeted tests and 174/174 full API tests (17 suites including isolated PostgreSQL) on 2026-12-03. Phase 4.2 verified by operator (160 default API tests + 3 PostgreSQL tests, six migrations). Baseline commit 12c19bd; Phase 4.2–4.5 consolidated checkpoint pending operator commit/push. Phase 4.5 full regression passed; see OBSERVABILITY_ANALYTICS_VALIDATION.md.

## Contract

Add `retry` to GET /observability/summary; no new endpoint or database migration. Keep authentication, membership and UTC execution creation cohort [start,end) unchanged. Filter on the parent execution, including surviving rows from deleted workflows; the step's own timestamp does not determine eligibility. Only httpRequest steps in RUNNING, SUCCESS or FAILED are eligible. Non-HTTP, SKIPPED and PENDING steps are excluded even if they contain data.

- eligibleSteps: all eligible steps; recordedSteps: valid non-empty persisted attempt histories; unavailableSteps: missing/null/empty histories; invalidSteps: malformed, over-limit or oversized histories. These categories partition eligibleSteps.
- attempts: completed recorded attempts in valid histories; retries: attempts minus one per recorded step; retriedSteps: valid histories with at least two completed attempts. A scheduled retry is not a completed attempt.
- recoveredSteps: SUCCESS step with more than one completed attempt and a successful final attempt; describes observed recovery after retries, not proof of causality. failedStepsWithRetries: FAILED steps with multiple valid completed attempts, including interrupted histories.
- terminalFailureSteps: FAILED steps whose final recorded attempt is a terminal failure (not a scheduled retry). openHistorySteps: valid histories ending in a scheduled retry; may be running or interrupted, not a prediction that another attempt will occur.
- coveragePct: recordedSteps / eligibleSteps * 100, null when no eligible steps. This is coverage of valid recorded histories, not a guarantee that the full history of every recorded step is known. Counts of attempts and retries are observed counts only; missing/invalid histories do not imply zero requests.

Reuse appendRetryAttempt from @nexus/execution-engine, the same validator used by the execution detail UI. Reject the whole invalid history. Do not infer counts from current retry policy, HTTP status or workflow result. Keep the engine and UI unchanged.

## Read strategy and bounds

Within the same Repeatable Read snapshot as phase 4.2, use a parameterized keyset query joining steps to workspace-scoped executions. Page size 250, ordered by unique step ID; only ID, type, state and retryAttempts are selected. JSON text above 16 KiB is marked invalid without returning its contents to the API; the normal persisted record is limited to MAX_RETRY_ATTEMPTS (currently four). No input/output/error/URL/credential projections; no raw history in the response. Accumulate one page at a time rather than loading all eligible steps. No silent truncation: if querying fails or the transaction times out, return the existing generic 500. Total database work still grows with eligible steps; text-size checking and keyset scans are not a scalability benchmark. Review EXPLAIN and measured latency with realistic volumes before optimizing; no new index, dependency or materialized view introduced. No arbitrary user-supplied cursor.

## Validation

Build API; run analytics-retry-metrics.spec.ts, observability.service.spec.ts and observability.controller.spec.ts; then run the complete API suite. Opt into the dedicated nexus_analytics_test PostgreSQL database with NEXUS_ANALYTICS_TEST_DATABASE_URL (never application DB). Reuse the migrated disposable container from Phase 4.2; each run inserts uniquely named fixtures. Coverage includes valid/invalid/legacy/oversized histories, excluded nodes, open histories, recovery vs terminal failures, paging, failure-safe behavior, parent cohort UTC boundaries and tenant isolation. No actual HTTP requests to external services are needed for these metrics tests. Do not mark complete until local build and all tests pass. Dashboard remains Phase 4.4.
