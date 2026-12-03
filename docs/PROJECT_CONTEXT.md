# Nexus — Project context

Baseline: 2026-12-03 · `main` · last confirmed published HEAD `d9a4ff5` (Phase 5.2); Phase 5.3 joint regression passed, checkpoint publication pending. See SECURITY_VALIDATION.md, EXECUTION_RELIABILITY.md, TECHNICAL_AUDIT_PHASE5.md and DEPENDENCY_SECURITY_VALIDATION.md.

This is a continuity record, not a production certification or a replacement for the original roadmap or institutional documents. Code assertions are based on the supplied snapshot; historical test results are reported evidence, not fresh executions.

## Mission and scope

Nexus is a web platform for software professionals to centralize REST API registration, build visual integration workflows, execute them asynchronously and observe their results, states, timings and failures. The core loop is Design → Execute → Observe. Initial scope: HTTP/HTTPS REST and JSON. SOAP, GraphQL, gRPC, mobile apps, arbitrary code execution, large connector catalogs, full API gateway/load balancing, infrastructure orchestration and multi-region deployment are outside the initial scope. Source: Propuesta Inicial, pp. 2–3.

The ITLA project has two parallel deliverables: working application and Trabajo de Grado. Avoid adding features merely to satisfy a module count; document real capabilities and actual limitations. ITLA preapproved topic 27 is Plataforma de Integración y Orquestación de APIs (Ideas Preaprobadas, p. 3).

## Architecture

pnpm workspace monorepo. `apps/web`: Next.js 16.4.5, React 19, Tailwind, React Flow. `apps/api`: modular NestJS core 12.6.3, JWT guards, Prisma 7.10.1. `apps/worker`: independent TypeScript BullMQ consumer. `packages/database`: generated Prisma client and data access. `packages/execution-engine`: shared graph, HTTP, context, conditional, retry and credential logic. PostgreSQL is authoritative for persisted executions; Redis/BullMQ transports jobs. The API creates a PENDING execution, snapshots the graph, creates steps and queues the execution ID. Worker processes it and updates database. Frontend uses polling, not WebSockets. Preserve asynchronous separation and backward compatibility.

Backend modules: Identity, Workspace, API Registry, Workflow, Execution, Credentials, Observability, Prisma. Frontend: /login, /dashboard, /apis, /apis/[id], /credentials, /workflows, /workflows/[id], /executions, /executions/[id], /settings, root redirect. Settings is a placeholder; do not advertise it as complete workspace administration. Registration is available via backend; no dedicated /register page in this snapshot.

Prisma schema: User, Workspace, WorkspaceMember, Api, ApiEndpoint, Credential, Workflow, WorkflowVersion, WorkflowExecution, WorkflowExecutionStep (10 models, six migrations). Retry histories are nullable JSON in WorkflowExecutionStep.retryAttempts, not a separate attempts table. WorkflowExecution has nullable workflow/version relations with SetNull; surviving executions remain visible in analytics after workflow removal. Version foundation is not equivalent to formal publication/version management.

## Analytics (Phase 4)

Authenticated `GET /observability/summary` provides 7d/30d/90d UTC creation-cohort counts, terminal success and measured duration, daily activity, HTTP retry/recovery coverage and bounded recent/failing workflow lists. Current inventory is independent of range. Repeatable Read and server-derived membership preserve a scoped consistent snapshot. Dashboard refreshes on demand; no polling or new dependencies/migrations. 648/648 fresh regression tests and 5/5 builds on 2026-12-03; browser and independent SQL execution metrics validated. Historical PENDING execution subsequently closed administratively in Phase 5.2; production-readiness gaps remain. See OBSERVABILITY_ANALYTICS_VALIDATION.md.

## Dependency security (Phase 5.1.1)

Production-only pnpm audit: 0 known advisories; full audit: 4 moderate glob/minimatch advisories deferred to Phase 5.5, no exclusions. Frozen lockfile and 648/648 tests, 5/5 builds and browser smoke passed after dependency changes. API coverage baseline: 73.37% statements, 69.97% branches, 75% functions, 73.05% lines. Existing lint findings unchanged. No runtime/schema changes or production certification. See DEPENDENCY_SECURITY_VALIDATION.md.

## Execution reliability (Phase 5.2)

PostgreSQL is authoritative for execution state. Atomic PENDING claim grants one worker processing ownership; ambiguous enqueue failures compensate only unclaimed PENDING records and skip pending steps transactionally. Producer acknowledgment deadline 5 s (not full HTTP deadline), no offline command queue or automatic command resend, worker reconnect policy unchanged. Explicit PENDING/RUNNING maintenance commands default to read-only, require confirmed downtime before apply, preserve history and never replay automatically. Unknown interrupted external outcomes remain explicit and durations null where unknown. Historical orphan closed and verified in UI. Fresh 700/700 tests and 5/5 builds, including five separate real-infrastructure reliability integrations. API line coverage 73.41%; security and lint baseline unchanged. No outbox, automatic recovery, distributed fence or exactly-once external effects; do not run reconciliation against active workers. See EXECUTION_RELIABILITY.md. Phase 5.3 local regression subsequently passed.

## Security hardening (Phase 5.3)

Explicit worker outbound destination policy and pinned HTTP/HTTPS transport, streamed 1 MiB encoded / 2 MiB decoded limits, strengthened identity and browser sessions, loopback listeners, bounded in-memory auth rate limiting, safe exception/diagnostic boundaries. Final local regression 817/817 (815 + 2 external) and five builds; API lines 84.86%. Prior browser smoke global history 80/58/22/0. No production advisories reported; four moderate development advisories, web lint 26 errors/2 warnings, API 3 warnings remain. Public-release gates include egress/TLS/proxy/distributed quotas, aggregate resource budgets and historical data/log review. See SECURITY_VALIDATION.md and component-specific docs. Next Phase 5.4 functional scope completion after Git checkpoint review.

## Invariants

- Resolve workspace server-side from authenticated user and existing membership policy; never trust a client workspace ID. Current single-workspace policy uses findFirst; do not add workspace selection incidentally.
- JWT HS256 with validated issuer/audience/claims and 15-minute expiration; browser sessions use HttpOnly SameSite Strict cookies, exact origin/custom header, no active localStorage token. Programmatic Bearer remains supported; no server-side revocation. Preserve guard and session contracts.
- Graph has one Start, valid references, valid terminal paths and no cycles. Save and Validate before Run. Execution snapshots preserve historical definitions.
- Dynamic references are opt-in, limited to ancestor outputs, preserve JSON types where appropriate; no arbitrary expressions. Inactive branches produce no outputs or HTTP attempts. Conditions use strict typed evaluation; invalid types/missing properties fail rather than choose FALSE.
- HTTP retries belong to steps; default one attempt, GET only for automated retries in V1; bounded backoff and recorded attempts. Do not invent attempts for legacy rows.
- Credentials: API key, Bearer, Basic; AES-256-GCM envelope, key external to database, scope tied to API/workspace/origin. OWNER required for credential CRUD/authenticated execution, API deletion and base URL changes. Secret references are static; worker checks access before each attempt. No secret logging or secret-bearing analytics projections. Existing safeguards are not full SSRF/egress or DLP controls. See all CREDENTIAL_*.md documents.

## Working method

Use incremental vertical slices with an explanation of purpose, affected files, design decisions and validation. Review actual source before changes. Deliver controlled .cjs scripts when implementing, prefer idempotent application and fail safely when baseline differs. Do not overwrite unrelated local changes. Validate targeted tests, regression suites, relevant builds and functional scenarios. Report what was actually run and what was only inspected. Keep documents updated, use synthetic secrets, and checkpoint at verified milestones. Preserve the historic docs/ROADMAP.md until an explicit update is reviewed.

## References

Local repository: docs/ROADMAP.md (historical planning), docs/OBSERVABILITY_ANALYTICS_DESIGN.md (current analytics contract and proposed sequence), docs/CREDENTIAL_*.md (security design and limitations). Academic sources: Propuesta Inicial and Avances/Entregables 1–6; Guía General del Trabajo de Grado (supplied excerpt); Ideas Preaprobadas y Lineamientos Generales. See ACADEMIC_TRACEABILITY.md and SESSION_HANDOFF.md for evidence and open decisions.
