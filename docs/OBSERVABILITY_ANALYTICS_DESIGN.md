# Observability & Analytics — phase 4.1

## Scope and source of truth
The existing execution details remain authoritative for individual runs. Analytics is a read-only, workspace-scoped projection over persisted `WorkflowExecution`, `WorkflowExecutionStep`, `Workflow` and `Api` records. No new event pipeline or database table is required for the initial dashboard. The existing ObservabilityModule will own the API; the execution engine and credential handling are unchanged.

## Metric semantics
- Periods: `7d` (default), `30d`, `90d`, UTC calendar dates including the partial current day. Use one captured clock value per request and an inclusive start / exclusive end (`createdAt >= start AND createdAt < end`). Always label dates UTC. This is a cohort by creation date with current recorded status, not a completion-time series.
- Inventory: current API and workflow counts across the workspace, independent of the chosen period.
- Execution counts: count each execution once, broken down into PENDING, RUNNING, COMPLETED, FAILED. Deleted workflows' surviving execution rows are still counted.
- Success rate: COMPLETED / (COMPLETED + FAILED) * 100. No terminal executions means null, not 0%. Pending/running are excluded. A successful FALSE condition or a branch skip is not a failed execution.
- Average duration: weighted mean of non-null valid durationMs values of terminal executions, rounded to nearest ms; include failed runs and label this explicitly. Report sample count; no samples means null, not zero. A measured zero is valid.
- Daily activity: one bucket per UTC date, filled with zero counts when there is no activity. Historical buckets reflect current recorded execution status. No invented historical values.
- Retry indicators (later subphase): completed persisted HTTP attempts only, retries = recorded attempts minus first attempt per eligible HTTP step, recovered steps require a successful step and final successful attempt after at least one retry. Missing/invalid histories are counted separately, never assumed to be zero attempts. Ignore skipped and pending steps. Explicitly distinguish incomplete coverage and terminal failure.

## API and security (planned next)
`GET /observability/summary?range=7d` authenticated by the existing JWT guard. Derive workspace membership on the server using the same current workspace policy as the execution module. Do not accept a client-asserted workspace ID. Permit workspace members to read the same execution aggregates they can already access; credential management remains owner-only. Use bounded grouped queries and explicit projections rather than loading full execution JSON. Do not expose request/response payloads, headers, URL query data, credential IDs, ciphertext, or raw errors. All query values parameterized; unknown range returns 400. Use consistent snapshot reads for related metrics when needed; do not claim real-time atomic consistency without it.

## Delivery sequence (proposed)
4.1 Metric contract and pure tests (this change). 4.2 Workspace-scoped aggregate backend and integration tests. 4.3 Retry analytics with validated histories and explicit coverage. 4.4 Dashboard integration, UTC activity chart and recent/failing workflow summaries with limits. 4.5 Functional validation, security/regression checks and Git checkpoint. Keep visual branding overhaul separate. Review query plans with realistic data before adding indexes; defer materialized views, external analytics systems and WebSockets until a measured need.

## Limitations
The phase 4.1 code defines computation semantics; it does not query a database, expose a route or change the Dashboard. No performance claim follows from pure tests. Data is limited to persisted records and their current states; this is not a historical event ledger. Retry metrics must not scan unbounded JSON and must distinguish missing historical histories. Security and workspace isolation of actual database reads require integration tests in subsequent work.
