# Workflow Version Lifecycle — Phase 5.4.3a design

Status: design proposal; implementation and operator inventory pending. Baseline e8c3f3954083e30464ef8d0be37ee7800041a5ba (registration published, clean HEAD matching origin/main per operator log). Accumulated 890 reproducible tests plus 2 external HTTPS diagnostics; not a fresh joint regression. Main inventory last verified 12 workflows, 12 versions, 80 executions and 328 steps. Actual status distribution and snapshot linkage must be inspected before schema changes.

## Existing implementation (reference archive plus prior installer postimages)

- Prisma already models WorkflowVersionStatus DRAFT/PUBLISHED, version number unique per workflow, schemaVersion, definition JSON, publishedAt and creator. Workflow create nests version 1 with empty graph; default status DRAFT. No publication route or new-version route in WorkflowController. Detail returns all versions ordered descending; list returns latest one and total count.
- WorkflowService.updateDefinition reads version status then normalizes/hydrates graph, checks credentials and updates by ID only. The separate status check is insufficient to guarantee immutability during concurrent publish/save. validateDefinition validates submitted graph rather than proving a particular saved revision was published.
- ExecutionService.create selects exact requested version ID scoped to workflow/workspace and validates graph, credentials and HTTP readiness, but does not require PUBLISHED. It stores an independent definition snapshot and steps before enqueue. Existing historical executions may reference a draft that was subsequently edited. Do not claim that current version definition or status reflects the historical run; its execution snapshot is authoritative.
- Workflow detail selects versions[0] and mounts editor without status restriction. Editor gates Run on locally saved and validated revision. This is not server-side publication or concurrency protection. Workflow deletion cascades versions; execution foreign keys are SetNull, so deleting can lose version linkage even though execution snapshots survive.

## Target contract and decisions

- Reuse current statuses, immutable published graph, monotonic version numbers, at most one editable draft per workflow. No automatic promotion/backfill of legacy drafts or rewriting of historical snapshots. Existing drafts remain editable, even if previously executed; after coordinated cutover they must be explicitly published before new runs. Current version status is not evidence of status at historical execution time. No assumption that all 12 versions are drafts until inventory confirms.
- Publication validates the exact saved revision, graph, HTTP readiness, workspace registry consistency and credential access using existing validators. Do not silently hydrate changed external metadata at publication: require resave if registry metadata differs. No network request during publication. No client-supplied destination or workspace authority. Publish atomic with save, use revision-based compare-and-set (prefer integer revision with additive migration, confirm after inventory). Stale saves/publish return 409 and no overwrite. Preserve existing published definition, timestamp and number. Repeated publication of same already-published revision may return existing resource, never generate another version.
- Create draft by copying an explicitly chosen published version, server assigns next number and creator. No implicit publish, no automatic run, no overwriting existing draft. Database-enforced uniqueness of one DRAFT per workflow where compatible with migration tooling; concurrent creation must resolve deterministically as conflict or existing draft, not two drafts. Validate source ownership and credential role for copy; reuse current workspace authorization and require OWNER for authenticated graphs. Preserve schemaVersion; reject unsupported schema rather than reinterpret. Version list/detail scoped to membership; do not expose credential plaintext. Existing GET detail already provides definitions, so avoid unnecessary duplicate routes; consider bounded history pagination later.
- Run selects exact published version ID (latest published by default in UI, historical published explicitly selectable); retains graph/HTTP/credential validation and existing secure worker, queue compensation and immutable execution snapshot. No draft run after coordinated UI/API cutover; before cutover preserve current behavior. Never change existing execution records or replay jobs. Published destination metadata remains frozen, but external services, registry references and credential revocation can affect runtime success; do not promise deterministic external responses.
- Published and historical versions read-only in editor, no save or mutation controls. Draft editing is separate from publication. Remount editor keyed by version ID; handle unsaved changes, stale responses and conflicts without implicit save/publish/run. Explicit publish of a saved revision; separate new-draft action. No automatic rollback; restoration as a new draft copied from historical publication suffices for V1.
- Preserve historical linkage: prohibit destructive workflow deletion when published versions or execution history exist; keep deletion of unused draft-only workflows, enforce race-safe checks with concurrent creation/execute/publish. Consider archive as a separate product decision, not part of this increment. Do not add user-visible version deletion or unpublish in V1.

## Proposed implementation sequence

1. 5.4.3a design and read-only inventory (this increment); verify source fingerprints and legacy states.
2. 5.4.3b persistence/concurrency foundation: choose migration only after inventory, revision/CAS and one-draft invariant, isolated DB migration and real concurrent tests. No main DB migration until isolated validation and backup. Do not introduce published-only execution gating yet.
3. 5.4.3c publish/new-draft service and history/delete protection, tests for ownership, stale revision, concurrent operations, graph readiness, credentials and no historical writes. Keep prior runtime compatible until UI cutover.
4. 5.4.3d version-aware UI and coordinated published-only execution contract, exact version selection, read-only history, unsaved-change handling, tests and builds. Deploy API and web together. Review draft-based fixtures and update them explicitly rather than bypassing production policy.
5. 5.4.3e real Nest/PostgreSQL/queue integration, browser smoke in isolated DB with retained synthetic user, compare old execution snapshots and version links, full relevant regression and checkpoint. No main history rewrite. Test old-version execution after new publication and rejects stale save, cross-workspace access, duplicate drafts, unpublished run, invalid publish, destructive deletion.

## Acceptance boundaries

No new code or schema in 5.4.3a. Status, revision, uniqueness, migration choice and actual workflow inventory remain pending. Compare counts and exact snapshot fingerprints in dedicated tests; counts alone do not prove integrity. No claim of external user evaluation or advisor approval. Version lifecycle is product-completion scope, not a separate explicit original functional commitment. Keep broader UX polish, CI/OpenAPI, deployment and user evaluation in their established roadmap phases.

## 5.4.3b — Revision and single-draft foundation (implementation, validation pending)

Operator inventory: 12 workflows, each with exactly one DRAFT, no PUBLISHED versions or publication dates; all 80 historical executions linked to drafts, 46 snapshot JSON values differ from current definitions, no unlinked records. No retroactive changes. Add revision INTEGER NOT NULL DEFAULT 0, nonnegative CHECK and SQL-managed partial unique index on workflowId WHERE status = DRAFT. Migration does not rewrite definitions, dates or history. Use migrate deploy, not db push; preserve custom SQL constraints in future migration review.

Save PATCH requires expectedRevision (integer 0..2147483646); validate POST retains original graph-only DTO. Read projections include revision. Save normalizes existing graph then performs one conditional update by ID, workflowId, DRAFT and expected revision, incrementing revision atomically. P2025 maps to static 409; stale clients must reload, no automatic conflict resolution or retry. Client tracks server revision separately from local dirty counter and only accepts matching ID, DRAFT, successor revision and graph arrays. Existing draft runs remain allowed until coordinated lifecycle cutover. No publish/create-version routes yet. Seven new Jest cases (3 unit, 4 isolated PostgreSQL) pending operator validation. Validate isolated migration before main backup/deploy; compare historical fingerprints and counts. Baseline 892; projected 899.

## 5.4.3c — Publication and draft management (implementation; validation pending)

Operator confirmed 8/8 migrations in both databases; all four SHA-256 table fingerprints equal before/after main migration (12 workflows, 12 versions excluding new revision, 80 executions, 328 steps). All 12 versions DRAFT revision 0; 46 historical snapshot differences preserved. Backup nexus_before_workflow_revision_2026-12-04_01-19-56.dump, 646976 bytes, SHA-256 846769145F64B277F65CB621C48D0C38DDE1309CA6E3C966678B5EA56C6596DF; archive listing checked, no restore test. 883 tests passed in 5.4.3b run, accumulated baseline 899 (897 reproducible + 2 external).

POST /workflows/:workflowId/versions/:versionId/publish accepts expectedRevision only, validates exact stored normalized definition, registry metadata, credential access, graph and HTTP readiness. No network, no replacement of saved JSON; CAS changes status and publishedAt only, revision unchanged. Stale/repeated publish conflicts. POST /workflows/:workflowId/versions accepts sourceVersionId only, copies exact published graph with next number, revision zero, no publication date. Current registry must still resolve the source; authenticated copies require current and frozen credential scope. One draft enforced by SQL index. Parent workflow row FOR UPDATE under READ COMMITTED serializes publish/copy/delete; execution insertion FK locks conflict with deletion. Unused drafts may be deleted; publications or history reject deletion (including version-linked history). No new migration or changes to execution gating until 5.4.3d. No guarantee against registry/membership changes after validation; run-time checks remain authoritative. No automatic retry or idempotency token for mutation. Twelve new isolated PostgreSQL cases, existing removal mocks updated; projected API 320 and accumulated 911. Pending local compile/Jest and real HTTP/UI integration.

## 5.4.3d — Version lifecycle UI and execution cutover

Operator 5.4.3c: 16/16 PostgreSQL cases, 70/70 workflow tests, 320/320 API in 33 suites, 17 paths. 5.4.3b both databases migrated (8/8); all four SHA-256 table fingerprints matched across 432 rows excluding only new revision, 12 DRAFT revision zero, 80 linked executions and 46 differing historical JSON snapshots preserved. Backup archive list passed, local SHA-256 recorded; not restored. NODE_ENV=development plus stale .next build issue resolved by removing variable and cache. No automatic legacy publication. 5.4.3d UI defaults to active draft (otherwise latest published), allows explicit history selection with reload and confirmation for unsaved changes, uses saved revision to publish, permits explicit resave of metadata, creates new drafts from selected publication, disables editor mutations in published views and while busy, selects exact version ID for run. ExecutionService rejects non-PUBLISHED before graph preparation, writes or enqueue. Published run uses backend frozen-definition checks rather than rehydrating against registry in UI. Existing synthetic queue and graph execution fixtures explicitly use published state; worker's pre-existing queued executions unchanged. No new migration. New pure client tests 10 and backend gate test 1; projected 321 API, 102 web, accumulated 922 (920 reproducible + 2 external). Browser and full isolated real HTTP/queue regression pending; no main database modifications required. Retain existing legacy snapshots and avoid automatic retry of lifecycle mutation after uncertain result.

UI boundary: version switching/reload protects unapplied-to-server graph edits after Apply; local inspector dialog fields must be applied first. Global application navigation is not guarded by this increment. Published view is an inert saved graph with read-only node JSON inspection.

## 5.4.3e — Workflow lifecycle acceptance (2026-12-07; Git checkpoint pending)

Supersedes the projected counts and pending validation notes above. Operator evidence from December 4 and 7, 2026 confirms implementation and acceptance of 5.4.3a–e. Both PostgreSQL databases have 8/8 migrations applied. No further schema or dependency changes in this checkpoint.

### Automated validation and corrections

- 5.4.3b: six builds passed, Prisma validate/generate passed, 308 API tests/33 suites and 883 tests freshly run across API, web, worker, database and engine. Isolated migration preceded main backup and deploy.
- 5.4.3c: API build passed; 16/16 isolated PostgreSQL lifecycle cases, 70/70 focused workflow cases and 320/320 API cases in 33 suites passed. Publication, copy, deletion, concurrent save/publish/copy/delete and execution-insert races, membership/credential scope and metadata validation covered.
- 5.4.3d: initial installer rejected an outdated execution test source before writing. Corrected installer preserved enqueue compensation cases. Next build initially failed because React Flow Changeset does not expose Array.filter; a three-file correction uses iterable checks, permits selection/dimensions and rejects mixed definition mutations while locked. API and Next production builds then passed; 49/49 focused API cases, 321/321 full API cases in 33 suites, 13/13 client lifecycle cases, 105/105 full web cases; zero reported failures/skips in those runs.
- 5.4.3e: five independent real PostgreSQL/Redis reliability integrations passed: queue outage/compensation/recovery (70 ms failure response in this run), atomic claim, pending reconciliation, running reconciliation and worker crash. No duplicate external POST observed in the tested race/redelivery scenarios. Existing test counts are not counted again.

| Component | Accumulated cases |
| --- | ---: |
| Execution engine | 416 |
| API | 321 |
| Web | 105 |
| Worker | 58 |
| Database | 9 |
| Independent integration cases | 14 |
| Reproducible subtotal | 923 |
| External HTTPS diagnostics | 2 |
| Total accumulated | 925 |

Baseline is cumulative, not a newly executed single full regression. Joint regression remains 5.4.5; manual acceptance checks are separate from automated counts.

### Browser smoke and isolated PostgreSQL evidence

2026-12-07, local Dominican Republic time (UTC-04:00). Registration QA Workspace, synthetic OWNER, DummyJSON QA GET /products, Version Lifecycle QA (Start → Get Products → End). Empty graph publication rejected; draft cannot run; valid saved revision published without revision increment; published editor prevented node/edge deletion and movement while permitting inspection. V2 derived from V1, inherited limit=2, edited to limit=3; unsaved edits disabled publication; second active draft disabled. Two browser tabs opened at V2 revision 3: A moved Start and saved revision 4; B moved End, save rejected with “Workflow draft changed. Reload before saving.” Publication disabled until reload; explicit discard/reload recovered A's graph at revision 4. V2 published at revision 4. Historical V1 ran after V2 publication. V3 restored from V1, not V2, then reloaded with all three versions visible; no save or publish of V3.

| Version | Status | Revision | limit | Published local time | Definition SHA-256 |
| --- | --- | ---: | ---: | --- | --- |
| 1 | PUBLISHED | 2 | 2 | 11:22:30 | 6c4e5e5c5288e7d3080a8a022d56cf8d143868ec5e2486252e0bd045bd862113 |
| 2 | PUBLISHED | 4 | 3 | 11:43:40 | 8d230619377b639d17cb5cdf602cf34c259f76778749bb691cbbc0cf69b2e5ce |
| 3 | DRAFT | 0 | 2 | none | 6c4e5e5c5288e7d3080a8a022d56cf8d143868ec5e2486252e0bd045bd862113 |

| Run order | Version | Execution ms | HTTP step ms | Attempt ms | HTTP | Products (SQL array length) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 1 | 421 | 371 | 337 | 200 | 2 |
| 2 | 2 | 271 | 239 | 229 | 200 | 3 |
| 3 | 1 | 348 | 321 | 311 | 200 | 2 |

All three runs COMPLETED, all nine steps SUCCESS, one recorded HTTP attempt per run and zero retries. SQL confirmed exact snapshot equality with each referenced publication for all three runs and response_limit/product_count 2,3,2. Definition fingerprints match for V1/V3 and differ for V2. Retain synthetic workspace/API/workflow, three versions and three executions in isolated database only. Mean 346.7 ms is descriptive, not a benchmark. External availability/content can change.

### Main database historical integrity

Main pre/post migration (2026-12-04) and final post-smoke (2026-12-07) fingerprints match for 432 rows; comparison excludes only the new WorkflowVersion.revision column. Hash computed over ordered per-row JSONB SHA-256 digests. The main migration initially required clearing stale process DATABASE_URL overrides; confirmed nexus at localhost:5432 before backup/deploy. After unexpected restart, both databases reported 8/8 migrations and synthetic QA OWNER remained present. No historical rewrite or automatic publication.

| Entity | Count | SHA-256 |
| --- | ---: | --- |
| Workflow | 12 | 93a11528e2592ef448759e91f6b9ca1bbbf768e793c4a5f11067be36e41b864f |
| WorkflowExecution | 80 | c6f253c0994fd339acce2be7c624424470d894101df31a9d897f5742e1565bba |
| WorkflowExecutionStep | 328 | fbd7044017ee2db8db64e350bb51c0d1d10c602c31645fe29f722329b83e4117 |
| WorkflowVersion | 12 | addb2a2a24b8cfcdc0a729681c125117730f5aedcb2a40003bb17e90529014f4 |

Main migration verification: 12 legacy DRAFT revision 0, no publication dates, 80 linked executions and 46 differing snapshot JSON values; partial unique index and validated nonnegative constraint present. Final fingerprint check does not independently recheck revision. Backup archive list validated and local hash recorded, not restore-tested. Final fingerprint text saved under operator's NexusBackups outside repository. No claim of complete database-wide integrity beyond checked tables/columns.

### Remaining boundaries and UX backlog

No blocking functional failures in browser acceptance. Phase 6: clear stale publication error when corrected draft is saved/validated; replace raw published node JSON with structured read-only inspector; offer Reload version instead of Retry save on revision conflict. Retain confirmation for discarded edits; global navigation and un-applied inspector fields are not covered by the graph dirty guard. Registry and credential permissions can change after publication; runtime checks remain necessary. No auto-merge, rollback-in-place, unpublish or version deletion. Existing 12 legacy drafts need explicit publication before future runs. Browser smoke used real authenticated API and queue; no new independent automated HTTP lifecycle suite beyond existing tests, no external user evaluation/advisor approval. No new dependencies; do not upgrade Prisma during checkpoint.
