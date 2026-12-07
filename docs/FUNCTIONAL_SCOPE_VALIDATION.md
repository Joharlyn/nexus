# Nexus — Functional scope validation (5.4.5)

Date: 2026-12-07. Verified implementation commit: `2d9fbd6dfa1384777d383c7c8050a89a11660b7b` (main and origin/main matched; clean tree). This checkpoint records developer/operator evidence, not independent certification or production readiness. Documentation publication pending.

## 5.4.5a — Build and component regression

Node v24.21.0, pnpm 12.8.1, Prisma 7.10.1. Frozen-lockfile installation in existing checkout, Prisma schema validation and generation, six builds (database, execution-engine, secure-http, worker, API and web) succeeded. No dependency upgrade or migration was performed in this regression. Test environment used isolated PostgreSQL 55432 and Redis 56379; normal services on 5432/6379 were not test targets.

| Component | Passed |
|---|---:|
| Execution engine | 416 |
| API (34 Jest suites) | 327 |
| Web | 120 |
| Worker | 58 |
| Database | 9 |
| Component subtotal | 930 |
| Independent controlled integrations | 14 |
| Controlled subtotal | 944 |
| External HTTPS diagnostics | 2 |
| Total | 946 |

Zero failures or skipped cases reported across this joint regression. Repeated targeted test invocations and manual QA are not counted again. The secure-http package is built and its behavior exercised through integration and component tests; no independent extra case count is assigned.

| API Jest coverage | 5.3 (%) | 5.4.5 (%) | Change (percentage points) |
|---|---:|---:|---:|
| Statements | 84.29 | 85.45 | +1.16 |
| Branches | 78.93 | 80.79 | +1.86 |
| Functions | 84.23 | 86.41 | +2.18 |
| Lines | 84.86 | 86.19 | +1.33 |

Jest coverage does not include all independent test processes or browser smoke. Some controllers remain uncovered in this report; prioritize critical request contracts and error paths rather than an arbitrary 100% target.

## 5.4.5b — Infrastructure and integration regression

| Independent test | Passed | Evidence |
|---|---:|---|
| Queue failure and recovery | 1 | Real isolated Redis outage, compensation, cold-start recovery, late delivery, acknowledgment-loss and real SQL rollback; outage response in 67 ms in this run |
| Atomic execution claim | 1 | Two clients, one acquisition, one local POST, terminal redelivery unchanged |
| Pending reconciliation | 1 | Missing job, existing/recent jobs preserved, claim race and rollback |
| Running reconciliation | 1 | Explicit maintenance, terminal evidence preserved, unknown durations null, rollback |
| Worker crash | 1 | Actual killed process after local POST, no extra POST on explicit redelivery |
| Network security | 4 | Default loopback denial, private DNS and local alias denial, redirect blocked, gzip and abort behavior |
| HTTP resource limits | 5 | Encoded/decoded boundaries, gzip/Brotli expansion rejection, recovery after overflow |
| Public HTTPS/TLS | 2 | DummyJSON HTTP 200; hostname mismatch rejected with ERR_TLS_CERT_ALTNAME_INVALID |

Disposable test Redis was recreated after validating its name, label, image and binding; initial PONG/DBSIZE 0. All four containers available after tests, PONG returned, repository remained clean. External probes depend on third-party services. Tested reliability scenarios do not establish exactly-once external side effects or automatic recovery.

## 5.4.5c — Functional and academic review

Original proposal section 4 (p. 3): ten core product capabilities are implemented and supported by prior component/integration and developer acceptance evidence. The eleventh scope item, testing and validation, remains incomplete at the product acceptance level.

| Original scope item | Current evidence |
|---|---|
| User management and access | Registration/login, authenticated routes, session and role checks; registration checkpoint e8c3f39 |
| API administration | REST API/endpoint CRUD and encrypted credentials; earlier deliverables and credential docs |
| Endpoint configuration and testing | Static defaults and standalone secure HTTP tests; 2e75218 |
| Visual workflow design | Start, HTTP, Condition, End; React Flow graph editor |
| Data exchange between nodes | Dynamic references to prior successful ancestor outputs; engine and integration cases |
| Workflow validation | Graph/config checks, revision CAS and publication validation; aabcaea |
| Execution engine | Ordered graph interpretation, conditions, snapshots |
| Asynchronous processing | Redis/BullMQ and separate worker, reliability checkpoint d9a4ff5 |
| Error handling and retries | Bounded retries, failure persistence and explicit reconciliation |
| History, traceability and observability | Per-step and execution history, retry analytics and dashboard; 76587ae |
| Testing and validation | Unit/integration regression and developer browser smoke; formal browser E2E and target-user evaluation still pending |

Complementary scope: immutable published workflow versions, one active draft and revision concurrency (aabcaea), account/workspace display-name management (2d9fbd6), security hardening (38f22ab). No new core domain identified as necessary. REST HTTP/HTTPS JSON scope retained; no SOAP/GraphQL/gRPC, arbitrary code, mobile app, full API gateway or connector catalog expansion. WebSockets conditional in proposal; polling is the chosen implementation. OpenAPI documentation of Nexus API is distinct from automatic external OpenAPI import.

Institutional requirements: problem-driven architecture and interacting domains present; technology foundation present; final attractive/responsive UX, consolidated documentation/diagrams/manual, target-user validation and measured scalability remain open. No institutional or advisor approval inferred. Thesis work continues in parallel: use supplied partial guide, obtain full guide/rubric and actual research evidence, no invented results.

Repository inspection at the verified commit: 27 tracked docs/ files, root/API/web README, docker-compose.yml services postgres and redis only, no tracked application Dockerfiles or .github workflow found. Search for Swagger/OpenAPI and Playwright code found only optional Playwright references in apps/web/pnpm-lock.yaml. API test/app.e2e-spec.ts is a starter GET / Hello World! assertion, not counted in 946 and not run here; its runtime validity was not established. Root and web pnpm lockfiles exist (plus Prisma migration_lock.toml, which is not a package-manager lockfile). Root scripts cover dev:web/api/worker and infra up/down/status, not the complete build/test sequence. API/web/worker TypeScript and Node type ranges differ; review rather than automatically upgrade or delete files. Some PowerShell output was mojibake; reconstructed traceability and roadmap text matches decoded terminal output, preserve UTF-8 and normalize CRLF only for preimage checks.

## 5.4.5d — Integrity after regression

Main PostgreSQL nexus: 2 users, 2 workspaces, 2 memberships, 4 APIs, 25 endpoints, 4 credentials, 0 matching registration QA users. All 12 workflow versions remain DRAFT revision 0. Historical SHA-256 reference from December 4 before revision migration matched all four groups:

| Table | Rows | SHA-256 |
|---|---:|---|
| Workflow | 12 | 93a11528e2592ef448759e91f6b9ca1bbbf768e793c4a5f11067be36e41b864f |
| WorkflowExecution | 80 | c6f253c0994fd339acce2be7c624424470d894101df31a9d897f5742e1565bba |
| WorkflowExecutionStep | 328 | fbd7044017ee2db8db64e350bb51c0d1d10c602c31645fe29f722329b83e4117 |
| WorkflowVersion | 12 | addb2a2a24b8cfcdc0a729681c125117730f5aedcb2a40003bb17e90529014f4 |

432 historical rows checked, excluding the additive revision column in the version fingerprint; revision independently checked. This is not a full database content comparison or a backup restore test. Inventory counts cannot establish content identity of users, APIs, credentials or other unchecked fields.

Isolated PostgreSQL: original Nexus Registration QA / Registration QA Workspace names, slug registration-qa-workspace-fd946338, OWNER role preserved. Version Lifecycle QA definitions match prior fingerprints:

| Version | Status | Revision | Definition SHA-256 |
|---|---|---:|---|
| 1 | PUBLISHED | 2 | 6c4e5e5c5288e7d3080a8a022d56cf8d143868ec5e2486252e0bd045bd862113 |
| 2 | PUBLISHED | 4 | 8d230619377b639d17cb5cdf602cf34c259f76778749bb691cbbc0cf69b2e5ce |
| 3 | DRAFT | 0 | 6c4e5e5c5288e7d3080a8a022d56cf8d143868ec5e2486252e0bd045bd862113 |

Three prior executions (V1, V2, V1) remain COMPLETED, each with 3/3 successful steps and definition equal to its referenced version. Keep synthetic QA records only in isolated DB. Prior settings inventory 1 API, 1 endpoint, 1 workflow, 3 versions, 3 executions, 9 steps was confirmed before this regression; this final query rechecks versions and executions, not all isolated resource fields.

## Closure and remaining gates

5.4.5a/b/c/d evidence complete; documentation Git publication pending. No implementation changes needed in this regression. Next 5.5.1 lint/static baseline; maintainability/dependency review, centralized scripts and clean-checkout reproducibility, OpenAPI, CI, final technical regression; 5.6 technical checkpoint; 6 UI/UX; 7 QA/release. See current ROADMAP.md. Existing UX and security residuals remain open. Do not claim formal E2E, user acceptance, performance, deployment or production readiness from this checkpoint. No advisor approval, complete guide coverage or complete backup restoration demonstrated. Preserve previous evidence and source attribution.
