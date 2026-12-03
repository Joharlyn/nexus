# Nexus — Phase 5.3 security hardening: final local validation

Date: 2026-12-03. Last confirmed published baseline `d9a4ff5` (main, origin/main). Operator terminal evidence from the complete 5.3.6 regression, supplied in two logs, plus previous incremental HTTP/browser checks. This is a local technical acceptance report, not a penetration test, production certification or independent participant evaluation. Git review and publication of this checkpoint are pending; do not infer a new commit hash.

## Validated environment and regression

Node v24.21.0, pnpm 12.8.1, Docker Engine 29.9.3 (earlier operator check), Prisma Client 7.10.1, Next.js 16.4.5. At the beginning of the final run all four container ports were bound to IPv4 loopback; main PostgreSQL/Redis healthy. Disposable labeled Redis test container on 56379 initially held seven keys, was safely recreated after identity checks and returned PONG/DBSIZE 0. Dedicated PostgreSQL test instance on 55432 remained running. No main volume deletion or migrations. Frozen install, Prisma validate/generate and five builds passed.

| Component | Passed |
|---|---:|
| Execution engine | 408 |
| Database | 9 |
| Worker | 58 |
| Web | 70 |
| API Jest (26 suites) | 256 |
| Reliability integrations | 5 |
| Local network integrations | 4 |
| HTTP resource limits | 5 |
| Local/isolated subtotal | 815 |
| Public HTTPS diagnostics | 2 |
| Total | 817 |

No failed or skipped tests were reported. This is one joint regression on the current code, not an addition of repeated runs. Compared with Phase 5.2 (700), +117 tests; compared with the Entregable 6 baseline (584), +233. Public HTTPS checks depend on external services and are tracked separately; local tests also depend on their documented infrastructure prerequisites.

## Observed security and reliability evidence

- Five independent reliability tests passed: real Redis outage compensation in 69 ms with 3 SKIPPED and no POST; original and cold-start producers recovered; normal job COMPLETED, late compensated delivery unchanged, one POST; acknowledgment-loss case preserved RUNNING; rollback preserved PENDING and the safe 503 recovery ID. Atomic claim with two real PostgreSQL clients produced one claim and one POST. PENDING/RUNNING maintenance preserved existing jobs, evidence and transaction rollback. Actual child process termination after one POST followed by explicit BullMQ deliveries did not repeat that POST; unknown outcome preserved. This does not establish automatic recovery or exactly-once external effects.
- Four local network integrations: default loopback denial; explicit mock opt-in succeeds once; synthetic private DNS answer and local alias denied; no redirect follow, gzip decoded, abort closes unfinished connection. Two public checks: DummyJSON HTTP 200 with one product and valid TLS; wrong hostname rejected with ERR_TLS_CERT_ALTNAME_INVALID. Application-level controls do not establish infrastructure egress isolation.
- Five response-limit tests: exact encoded limit accepted, chunked overflow rejected, exact gzip decoded limit accepted, gzip/Brotli decoded overflow rejected, subsequent normal request succeeds. Bounds are 1 MiB encoded / 2 MiB decoded per response, not a global memory budget.
- Identity: byte-bounded password policy, real concurrent registration conflict, strict JWT claims and 15-minute lifetime, browser HttpOnly/SameSite Strict cookie, exact origin/custom header CSRF controls, no active localStorage token, preserved programmatic Bearer. Isolated HTTP/PostgreSQL tests and prior browser smoke passed. Cookie cleared on logout; no server-side revocation.
- Infrastructure: loopback listeners and container mounts verified in earlier smoke; safe HTTP headers and authenticated CORS, shared login/session quota (10 HTTP 401 then 429, Retry-After 900) and logout after quota exhaustion verified against actual servers. Local rate limiter only; no distributed quota or production TLS test.
- Safe diagnostics: controlled API/worker/engine errors, parser and DTO failures, safe typed queue recovery ID. Ten focused API exception tests passed; final API regression also passed. Functional workflow payloads and intentional domain diagnostics remain distinct from sanitized errors. No historical data rewrite.

## Coverage (API Jest only)

| Metric | Phase 5.2 | Phase 5.3 | Change (percentage points) |
|---|---:|---:|---:|
| Statements | 73.67% | 84.29% | +10.62 |
| Branches | 70.10% | 78.93% | +8.83 |
| Functions | 75.89% | 84.23% | +8.34 |
| Lines | 73.41% | 84.86% | +11.45 |

Line coverage: Identity/Auth 98.31%, Identity 96.96%, Observability 98.19%, API Registry 88.88%, Credentials 83.44%, Workflow 82.22%, Execution 70.31%, Prisma 50%. API exception filter, HTTP server policy, password policy, JWT guard and authentication rate-limit policy have 100% line coverage. Execution service 84.92%, queue service 20.83%, bounded producer 100%. Several controllers/bootstrap files have zero coverage in this report; independent integrations are not included in Jest coverage. Coverage is not evidence that every branch, attack or end-to-end user journey is verified.

## Dependency audit and lint

Production audit: no known vulnerabilities found. Full audit: four moderate advisories in development tooling paths (minimatch GHSA-g3hv-75wg-m249 and GHSA-c859-jr93-m5j4; glob GHSA-3g3m-2fjr-6pw4 and GHSA-qxr8-q827-836c). Same count as Phase 5.2; no automatic upgrades or exclusions. Reassess compatible fixes in Phase 5.5. Audit is a dated advisory snapshot, not a guarantee.

Oxlint: 0 errors, 3 warnings (previously 1): intentional control-character regex in access-token-policy.ts, sort without comparator in identity-security.postgres.spec.ts, and existing redundant default in analytics-metrics.ts. ESLint: 26 errors / 2 warnings (previously 23/2); command exited 1. Errors: 20 CommonJS require imports in six test files, three synchronous effect state updates, three unescaped JSX characters. Warnings: missing handleUnauthorized dependency and unused _previous. New three web errors are require imports in session-request.test.cjs. Do not globally disable lint rules; preserve security checks and request cancellation behavior. Phase 5.5 remains open.

## Local acceptance versus public release gates

| Finding | Local status | Remaining work / limitations |
|---|---|---|
| SEC-01 | Application outbound policy, DNS pinning, TLS and network tests validated | Independent egress isolation, restricted routing/resolvers, deployed policy and standalone endpoint-test reuse; do not expose arbitrary outbound execution to untrusted users yet |
| SEC-02 | Per-response limits and cancellation validated | Aggregate execution/concurrency/storage budget, parsed JSON resource costs and load testing; known retryable HTTP statuses retain bounded retry semantics |
| SEC-03 | Local port isolation, HTTP headers, CORS and auth quotas validated | Production HTTPS/HSTS, reverse proxy trust, distributed/edge limits, execution admission, private service network/auth, frontend CSP and deployment validation |
| SEC-04 | Password/JWT/session and registration race validated | No refresh or revocation; copied tokens valid until expiry; XSS can still issue requests; legacy >72-byte password recovery, stronger KDF/MFA and public session deployment review |
| SEC-05 | New API/parser/DTO and execution/job exception boundaries validated | Historical records, intentional functional payloads/URLs/domain diagnostics and library-managed logs not fully sanitized; retention/redaction and release review |

## Prior browser smoke and next step

Earlier 5.3.4d browser smoke: 4 APIs, 4 credentials, 12 workflows, Customer Sync COMPLETED in 2.42 s (three successful steps, one attempt, no retries). Global history 80 total / 58 completed / 22 failed / 0 active. Dashboard before this run: 50 total in 7d, 35 completed, 15 failed, 70% success, 669 ms, 65 attempts, 14 retries, 6 recovered, coverage 51/81. Post-run aggregates not captured. Login and logout screen shown; final direct unauthenticated navigation not independently visible. Do not reuse uncensored session-token screenshots. No new final browser run after the 5.3.5 diagnostics changes; automated final regression and earlier smoke are separate evidence.

Local technical regression passed; final Git diff/status/container check and commit/push are not yet supplied. Keep services stopped through checkpoint review. Next: Phase 5.4 functional scope (standalone registered endpoint testing through the same secure transport, registration UI, formal version lifecycle and minimum settings; review actual source/proposal first), then Phase 5.5 quality, 5.6 consolidation, Phase 6 UI/UX, Phase 7 QA/release. Maintain thesis and manual in parallel. No claim of independent user evaluation or deployed public security. See OUTBOUND_NETWORK_SECURITY.md, IDENTITY_SECURITY.md, INFRASTRUCTURE_SECURITY.md and SAFE_DIAGNOSTICS.md.
