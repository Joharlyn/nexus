# Nexus — Final technical checkpoint (Phase 5.6)

Evidence date: 2026-12-07. Verified source checkpoint: `c8f920562f8536429e30e5d63d4ea0c675f85b58` (CI implementation). No production release is asserted. This document records observations from the operator's console and browser screenshots, not new executions by the documentation installer.

## Automated regression and portability

| Group | Passed | Failed / skipped |
|---|---:|---:|
| Execution Engine | 422 | 0 |
| Database | 9 | 0 |
| Worker | 58 | 0 |
| Web | 128 | 0 |
| API (35 Jest suites) | 334 | 0 |
| Controlled integration | 14 | 0 |
| External HTTPS diagnostics | 2 | 0 |
| Total local baseline | 967 | 0 |

The 951 regular cases passed in the original workspace and a clean Windows worktree at `ef4aca6`; the 16 independent cases were rerun at `c8f9205`. These are distinct baseline cases, not a sum of repeated runs. Six builds, API/web lint and both audits passed. API coverage: statements 85.90%, branches 81.51%, functions 87.12%, lines 86.63%. The audits found no known vulnerabilities at the time of execution; they are not proof of absolute security.

Windows: pnpm frozen installation (965 packages reused from the store, 29.8s), Prisma generation (108ms), six builds and the regular regression passed without private environment files or prebuilt artifacts in the clean checkout. Test database and package cache were reused. Both worktrees were clean after verification.

Linux: [GitHub Actions run #1, verify job](https://github.com/Joharlyn/nexus/actions/runs/47922753647/job/146989882275) for `c8f9205` succeeded. Total workflow 2m 8s; job 2m 3s. All visible steps passed, including frozen install (14s), migrations on a fresh disposable PostgreSQL database (4s), build/regression/lint/audits (64s), the regression floor/no-skips guard and repository integrity. This is screenshot evidence of successful steps; individual expanded CI log counts were not captured. The configured floor is 951 tests, with 35 Jest suites. CI does not run the independent 16 cases or deploy the application.

## Reliability and transport

Controlled integration: real Redis outage returned FAILED with three SKIPPED steps in 70ms and no POST; producer recovery, duplicate delivery, atomic PostgreSQL claim, PENDING/RUNNING reconciliation, rollback, abrupt worker process termination and evidence preservation passed. Four network policy cases and five resource limit cases passed. Public HTTPS: DummyJSON HTTP 200 and invalid certificate hostname rejection passed. These validate the exercised scenarios only; they do not imply exactly-once external effects in general. All four active containers remained available after the run. The previous test Redis was stopped and renamed, not intentionally flushed or deleted.

## Historical database integrity

Read-only repeatable-read verification on the primary `nexus` database: all ten table counts matched the reference, total 471 records. User 2; Workspace 2; WorkspaceMember 2; Api 4; ApiEndpoint 25; Credential 4. The known QA registration email is absent. The four tables below matched their December 4 fingerprints exactly (432 records). The other 39 records were checked by count only.

| Table | Count | SHA-256 |
|---|---:|---|
| Workflow | 12 | `93a11528e2592ef448759e91f6b9ca1bbbf768e793c4a5f11067be36e41b864f` |
| WorkflowExecution | 80 | `c6f253c0994fd339acce2be7c624424470d894101df31a9d897f5742e1565bba` |
| WorkflowExecutionStep | 328 | `fbd7044017ee2db8db64e350bb51c0d1d10c602c31645fe29f722329b83e4117` |
| WorkflowVersion | 12 | `addb2a2a24b8cfcdc0a729681c125117730f5aedcb2a40003bb17e90529014f4` |

Algorithm: convert each row to jsonb text (remove `revision` for WorkflowVersion), hash UTF-8 with SHA-256, encode hex, concatenate these hex hashes in ID order with an empty separator, then SHA-256 the resulting UTF-8 string and encode hex. All 12 historical versions are DRAFT with revision 0, verified separately. Eight committed migrations were recorded as applied, with no rollbacks; fresh database migration step also passed in CI.

## Dashboard and API documentation

The isolated Registration QA Workspace displayed one API, one workflow, five completed executions, zero failures/active executions, 100% success rate and 360ms mean duration for 7, 30 and 90 UTC days (December 1, November 8 and September 9 through December 7 respectively). Recorded attempts 5; retries/recovered steps 0; history coverage 100%; all five displayed history-quality/outcome counters 0. Rapid range switching retained the last selected range, confirmed by operator. Network screenshot: 13/13 completed summary requests returned 200, observed 28–68ms (local, not load testing). Console screenshot: no unexpected application errors visible. Next.js dev information and browser self-XSS warning are not application failures.

OpenAPI 3.1 inventory: 37 operations, 24 paths, 58 schemas; matching runtime route registration was observed. Static inventory passed locally and in CI. No interactive documentation is exposed. Full formal OpenAPI lint and exhaustive response-schema conformance remain outside this evidence.

## Gate and remaining work

Phase 5 technical acceptance evidence is complete; publication of this documentation is the checkpoint. Phase 6 visual improvements must preserve API contracts, authentication, authorization, stored data and workflow semantics. Phase 7 remains open: browser E2E, realistic performance/load and production security review, target-user acceptance, deployment packaging, backup/restore, manuals and demo. The academic document, research results and institutional requirements remain separate deliverables; do not invent evaluation results. Dependency image digests, secondary web lockfile and existing line-ending policy remain explicitly deferred. The clean Windows worktree and archived test Redis may be cleaned up deliberately later, not automatically.
