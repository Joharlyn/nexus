# Nexus — Academic traceability and release gaps

2026-12-03. Evidence inventory and proposed release checklist, not a newly approved scope or finished thesis.

## Institutional requirements

Ideas Preaprobadas y Lineamientos Generales, pp. 3–4: topic 27 API integration/orchestration; solve real problem or improve technology, at least three interacting modules, modern intuitive UI/UX, modern technology, complete technical documentation/diagrams/user manual, evidence of unit/integration/user tests, scalable architecture. Nexus uses API Registry, Workflow, Execution and Observability as main interacting domains, plus Identity and Credentials. Architecture and code support the integration/scalability foundation; user validation and release readiness still require evidence.

## Submitted evidence

| Source | Date | Evidence / checkpoint |
|---|---|---|
| Propuesta Inicial | September 2026 | REST scope, objectives, architecture, plan, testing and thesis commitment |
| Avance 1 | 2026-10-02 | Foundation, environment, initial modules, roadmap |
| Avance 2 | 2026-10-15 | Auth, workspace, API registry, 5 API tests |
| Avance 3 | 2026-11-11 | CRUD APIs/endpoints, PostgreSQL, 17 API tests |
| Entregable 4 | 2026-11-18 | Visual workflows, graph validation, async worker, history; 49 API tests |
| Entregable 5 | 2026-11-25 | HTTP advanced, polling, dynamic references; 223 engine/API tests; fc8b6d2 |
| Entregable 6 | 2026-12-02 | Conditions, retries, encrypted credentials Phase 3.7 + hotfix; 584 accumulated tests; 73b67e2 |
| Phase 4.1 | 2026-12-03 | User terminal: 138 API tests incl 15 new analytics tests; committed in 12c19bd |
| Phase 4.2–4.5 | 2026-12-03 | Analytics API, retry coverage, dashboard and validation; 648/648 fresh regression tests, 5/5 builds; browser and independent SQL checks; consolidated Git checkpoint 76587ae published |
| Phase 5.1–5.1.1 | 2026-12-03 | Static audit, queue diagnostic, dependency remediation, final 648/648 tests and 5/5 builds, API coverage and browser smoke; production audit 0, full audit 4 moderate deferred; Git checkpoint 49bbcf3 published. See DEPENDENCY_SECURITY_VALIDATION.md |
| Phase 5.2 | 2026-12-03 | Atomic claim, enqueue compensation, bounded producer, administrative reconciliation, five isolated reliability integrations including actual process death; 700/700 fresh tests, 5/5 builds, API coverage and core browser smoke; published d9a4ff5. See EXECUTION_RELIABILITY.md |
| Phase 5.3 | 2026-12-03 | Outbound policy, response limits, identity/sessions, infrastructure, safe diagnostics; 817/817 joint regression (815 local/isolated + 2 external), five builds, API line coverage 84.86%, prior browser smoke; Git publication pending. See SECURITY_VALIDATION.md |

## Traceability: original proposal vs current snapshot

| Commitment | Status / next action |
|---|---|
| Register/login, protected access | Backend and login present; password/JWT/session and concurrent registration controls validated, dedicated registration UI still absent; review expected UX |
| API and endpoint CRUD | Present, prior functional evidence |
| Endpoint request configuration and standalone endpoint test | Implemented in 5.4.1: nullable static defaults, authorized single-request testing with shared transport, credential scope, bounded previews and API Registry panel; seven real integration tests and browser smoke passed. Final read-only inventory and Git publication pending; see FUNCTIONAL_SCOPE_COMPLETION.md |
| Visual Start/HTTP/Condition/End, data mapping, graph validation | Present, prior functional evidence |
| Async worker, error handling, retries | Present; Phase 5.2 real concurrency, Redis outage, rollback, explicit reconciliation and process-death evidence. No automatic recovery or exactly-once guarantee |
| Execution history and diagnostics | Present, prior functional evidence |
| Encrypted API credentials | Present, Phase 3.8 later completion reported; preserve actual evidence |
| Analytics | 4.1–4.5 technical validation complete; checkpoint 76587ae published. See OBSERVABILITY_ANALYTICS_VALIDATION.md |
| Responsive attractive UI/UX | Final visual refinement still to plan; do not conflate functional placeholder with completion |
| Formal workflow publication | Version schema/snapshots present, formal lifecycle not established as delivered; verify scope |
| OpenAPI, CI, deployment | Mentioned in original proposal; no CI workflow in snapshot, no confirmed OpenAPI setup or deployed environment; verify commitments |
| WebSockets | Conditional technology in proposal; polling implemented and documented; no automatic requirement to replace it |
| Unit/integration/E2E/user evaluation | 817 fresh tests (815 local/isolated, 2 external) incl PostgreSQL integration and five separate reliability integrations, developer browser QA and prior independent SQL; root-only API E2E spec is not complete product E2E coverage; independent user evaluation evidence not supplied |
| User manual, technical docs, final thesis/presentation | Prior technical reports available, consolidated thesis/manual/final rubric not supplied |

## Thesis structure required by supplied ITLA guide

The provided PDF is a 15-page excerpt: cover plus printed pages 7–20 of 30. Do not claim full institutional guide coverage. Visible sections:

- Preliminary material: cover, topic/title, contents, table/figure indexes where needed, acknowledgments, dedication, summary/abstract.
- Chapter I: general research framework; introduction, justification, problem, scope/limits, general and specific objectives, variables/indicators.
- Chapter II: theoretical foundations; national/international antecedents, literature, organizational/situational description if needed, conceptual/contextual framework.
- Chapter III: methodology; type/approach, limits/location, population/sample, methods, techniques/instruments, inclusion/exclusion, ethics.
- Chapter IV: results and solution; results description, proposal description/justification/objectives, configuration/modeling, technical, legal (patents/licenses), organizational, economic/financial (initial investment, funding, projected cash flow, NPV/VAN, IRR/TIR, break-even).
- Conclusions, recommendations, bibliographic references, appendices/annexes.

Visible format: letter paper, 1-inch digital margins, Times New Roman 12, double spacing except tables/figures, left alignment, first-line indentation, APA-style headings and references; lower-case Roman preliminary page numbering and Arabic body numbering; abstract 150–200 words and suggested five/six keywords. Guide recommends at least 20 references with 60% published within five years; antecedents guidance calls for three national and three international works or the stated alternatives. Check full guide/advisor requirements before final formatting. Do not invent survey data, financial results, citations or approvals.

## Proposed release gates (not historical commitments or phase numbers)

1. Analytics technical acceptance and evidence consolidated; checkpoint 76587ae published.
2. Compare proposal vs implemented scope, close or explicitly document approved deviations; review final UI/UX and direct endpoint testing, registration experience, version lifecycle and deployment requirements before expanding.
3. Validate full system (real PostgreSQL, Redis, worker, frontend; end-to-end flows, regression, access control, synthetic secrets, user evaluation). Review production security limits: SSRF/egress, TLS, key provisioning, token storage, logging, queue/recovery, dependency and performance review. Do not claim production-ready solely from passing tests.
4. Finish thesis, technical documentation, reproducible setup, user manual, presentation/demo and final release evidence; confirm advisor rubric and full guide. Keep academic progress in parallel, not only after coding.

## Evidence still to obtain when needed

Safe .env.example templates received separately; original raw Phase 3.8 functional evidence; current consolidated thesis draft (if any); complete institutional guide (missing pages), exact final assignment/rubric and advisor feedback (if any); user evaluation data and instrument; deployment and security validation evidence. Review outstanding evidence before final release and thesis submission.

## Phase 5.4 scope review — 2026-12-03

Phase 5.3 publication confirmed at `38f22ab`. Original proposal section 4 (p. 3) explicitly requires configuring and testing endpoints before workflow use; dedicated registration UI remains absent. Formal publication and settings are proposed product-completion decisions, not explicit standalone section 4 commitments. Section 5 (p. 4) includes OpenAPI, CI, version persistence and Playwright; validate actual release evidence later. See FUNCTIONAL_SCOPE_COMPLETION.md for the proposed acceptance contract. No new functionality or advisor approval is claimed.

## Phase 5.4.1 evidence — 2026-12-04 UTC

Original proposal section 4 p. 3 endpoint configuration and independent testing is implemented and technically validated. Both PostgreSQL instances received the additive nullable defaults migration; main migration counts preserved. Six component builds validated during increments; cumulative 882 tests (880 reproducible + 2 external), including 301 API tests/32 suites, seven real endpoint HTTP/PostgreSQL integration scenarios and 82 web contract tests. Browser evidence shows public endpoint tests, configuration save/reset/clear, required-path validation and mutation confirmation; visible workflow metrics unchanged. Git publication and final read-only inventory pending; joint regression, final UX, deployment and independent user evaluation remain open. No advisor approval or independent user evaluation is inferred from this developer smoke.

## Phase 5.4.2 evidence — 2026-12-04 UTC

Registration UI closes the remaining user-registration interface gap in identity and access management. Existing backend transaction creates user, workspace and OWNER membership; frontend now exposes /register and explicit sign-in after successful creation with client validation and fixed diagnostic messages. Production Next.js build and 10 new client tests passed; full web regression 92/92. Developer browser smoke and isolated PostgreSQL join confirm synthetic account registration, OWNER association, empty workspace Dashboard, invalid password/mismatch and duplicate-email feedback; operator reports unauthenticated Dashboard redirect. Main inventory comparison confirms 25 endpoints with no persisted defaults, 80 executions, 328 execution steps and no matching registration QA user, closing the previously pending 5.4.1 inventory check. Endpoint feature published at 2e75218. Cumulative baseline 892 (890 reproducible + 2 external); 5.4.2 publication and joint regression still pending. No independent user evaluation, advisor approval, production-readiness claim or email verification/recovery inferred. Preserve evidence for Chapter IV and user manual; final screenshots should omit unrelated browser chrome and personal data.

## 5.4.5 — Joint functional validation (2026-12-07)

Implementation commit `2d9fbd6dfa1384777d383c7c8050a89a11660b7b` verified clean and synchronized with origin/main. 5.4.3 published aabcaea and 5.4.4 published 2d9fbd6; supersedes earlier pending publication statements. All six component builds and 946/946 joint regression cases passed (930 component + 14 controlled independent + 2 external HTTPS; 944 controlled subtotal; zero reported failed/skipped). API 327 cases in 34 suites; coverage statements 85.45%, branches 80.79%, functions 86.41%, lines 86.19%. Main four historical fingerprints matched (432 rows, revision excluded in version fingerprint and independently checked); 12 DRAFT revision 0, no QA user. Isolated QA original names, three definition fingerprints and three completed matching snapshots with nine successful steps preserved. See FUNCTIONAL_SCOPE_VALIDATION.md for full evidence and limitations. 5.4.5 evidence complete; documentation checkpoint Git publication pending. Next 5.5.1 lint/static analysis, then maintenance, reproducibility, OpenAPI, CI and final regression. No new feature or dependency change in this checkpoint. Keep academic deliverables in parallel and do not count manual checks as automated cases.

### Current traceability supersession

The original proposal section 4 ten functional capabilities are implemented (including endpoint testing and dedicated registration); its testing/validation item remains partially complete. Version publication and Settings now delivered as complementary functionality. See the eleven-item matrix in FUNCTIONAL_SCOPE_VALIDATION.md. The full regression is fresh, not cumulative-only. Developer browser acceptance is not independent target-user evaluation. Repository inspection: no implemented OpenAPI, CI, Playwright or application Dockerfiles identified; Docker Compose supports postgres/redis, starter Jest E2E asserts Hello World only and was not run. These are open release commitments, scheduled in current ROADMAP.md (OpenAPI and CI in 5.5; browser E2E, deployment and user acceptance in 7). Final UX remains phase 6; scalability and production security require measured/operational evidence. Guide excerpt and advisor limitations above still apply; no invented academic results or certification. Continue thesis and evidence consolidation alongside engineering.

## 5.5.2 — Maintainability and dependency evidence (2026-12-07)

Implementation commits: Node Types `ff2c3048b26751e8f6676c7ccbacf1c84af66077`, TypeScript `443f45cedd3ca8a9be2c3462a8de41e4b3e64109`. Three targeted consolidation groups reduced independent implementations from 12 to 3 (75% for these groups, not repository-wide duplication). Four direct Node type declarations aligned to 24.19.0; six TypeScript declarations pinned to 6.0.3. Operator output confirms six successful builds, 951/951 component cases, API coverage 85.90% statements / 81.51% branches / 87.12% functions / 86.63% lines, and zero known dependency advisories in production and complete audits. The 967 accumulated baseline includes 16 independent cases awaiting fresh regression. See MAINTAINABILITY_VALIDATION.md for boundaries. This supports maintainability, reproducibility and testing evidence for Chapter IV; it is not independent user evaluation, deployment certification, or proof of global coverage. OpenAPI, CI, formal browser E2E, reproducible deployment, user validation and thesis/manual remain open.

## Reproducibility evidence — 2026-12-07

Published tooling `ef4aca6`; a clean Windows worktree passed frozen installation, six builds, 951/951 tests, unchanged API coverage and both dependency audits. See REPRODUCIBILITY_VALIDATION.md and LOCAL_SETUP.md. Linux CI and final independent regression are pending.

## Final technical validation evidence — 2026-12-07

See FINAL_TECHNICAL_CHECKPOINT.md for 967 distinct local baseline cases, coverage, reliability, data integrity, portability, API inventory and Dashboard evidence. These are technical results, not target-user acceptance, formal performance evaluation or production release. Retain those limitations in the thesis.


## Phase 6 and browser E2E evidence — 2026-12-07

Phase 6 published at `ab267b8`; 957 regular tests and six builds passed, with unchanged API coverage. Corrected Chromium browser suite passed all three scenarios (12.5 s) on isolated infrastructure, including visual workflow save/reload/publish, asynchronous execution and analytics. This supports functional integration evidence for Chapter IV, not independent target-user acceptance. Initial 1/3 run and test-only corrections documented in QA_RELEASE_VALIDATION.md. Performance and accessibility smoke, release deployment and academic user evaluation still require observed evidence.

## Final QA evidence — 2026-12-07

Post-correction regular regression 957/957, six Chromium scenarios 6/6, 19 controlled independent cases across runs; 982 controlled distinct cases and two separately classified public diagnostics. API coverage unchanged. Two local 90-request analytics benchmarks with P95 below 100 ms at concurrency 1/5/10 in an empty synthetic workspace; no production capacity claim. Security and limited responsive/keyboard/reduced-motion smoke passed. Record the initial E2E failures, transport correction and external diagnostic limits transparently. See QA_RELEASE_VALIDATION.md. Deployment, backup/restore and independent user acceptance remain open.


## 7.5 — Documentation consolidation (2026-12-07 AST)

Implementation/deployment checkpoint `147366c` pushed clean and received as intact Git archive. GitHub Actions #8 (`fbf3dcb`) and #9 (`147366c`) passed in 2m 9s each; #10 (`15cfb15`) passed in 2m 11s. All ten runs shown in the operator screenshot are green. Documentation checkpoint `15cfb15` was pushed and its clean local HEAD matched origin/main. The four GitGuardian detections were reviewed: two parser false positives and two deliberately synthetic test credentials; operator confirmed handling them. This is not a full history secret audit. Supersedes earlier pending CI statements for `fbf3dcb`, and earlier pending local deployment/recovery statements. See [consolidated evidence](RELEASE_EVIDENCE.md), [technical manual](TECHNICAL_MANUAL.md), [user manual](USER_MANUAL.md), [data model](DATA_MODEL.md), and [demo/acceptance protocol](DEMO_AND_ACCEPTANCE.md). Documentation prepared from exact checkpoint; independent acceptance, public production hardening, institutional guide/rubric and final thesis remain open. No code, schema, dependency or runtime changes in this documentation increment.
