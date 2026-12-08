# Nexus Technical Roadmap — current plan

Updated 2026-12-07 AST after documentation publication and ten successful CI runs. See FINAL_TECHNICAL_CHECKPOINT.md. This active plan supersedes the historical roadmap reproduced below; the old phase numbering is retained solely as original planning evidence. Dates are evidence dates, not deadlines. See FUNCTIONAL_SCOPE_VALIDATION.md, ACADEMIC_TRACEABILITY.md and SESSION_HANDOFF.md.

## Completed engineering milestones

| Phase | Status / evidence |
|---|---|
| 1 — Foundations | Implemented; Windows and Linux clean-source verification passed |
| 2 — Workflow and execution foundation | Implemented; prior deliverables |
| 3 — Advanced orchestration | Implemented; conditions, retries and credentials |
| 4 — Analytics and observability | Published 76587ae |
| 5.1 — Technical audit | Published 49bbcf3 |
| 5.2 — Execution reliability | Published d9a4ff5 |
| 5.3 — Security | Published 38f22ab |
| 5.4.1 — Endpoint configuration and testing | Published 2e75218 |
| 5.4.2 — Registration UI | Published e8c3f39 |
| 5.4.3 — Workflow version lifecycle | Published aabcaea |
| 5.4.4 — Workspace and account settings | Published 2d9fbd6 |
| 5.4.5 — Functional scope validation | Published 6ac9800; 946/946 joint tests, six builds, academic review and integrity passed |

## 5.5 — Code Quality (validated)

- 5.5.1 Linting & Static Analysis: API/web lint findings resolved; final regression and both audits passed. See CODE_QUALITY_VALIDATION.md.
- 5.5.2 Maintainability & Dependency Review: Maintainability and dependency alignment published at 1ed4b61; TypeScript 6.0.3 and direct Node types 24.19.0. See MAINTAINABILITY_VALIDATION.md.
- 5.5.3 Monorepo Scripts & Reproducibility: Centralized tooling and Windows clean checkout verified at ef4aca6; Linux CI verified subsequently. See REPRODUCIBILITY_VALIDATION.md and LOCAL_SETUP.md. Secondary web lockfile retained; no mass line-ending normalization.
- 5.5.4 OpenAPI Documentation: Static OpenAPI 3.1 contract inventory verified, published at a709441 (37 operations, 24 paths, 58 schemas); no interactive docs mounted. Full standards lint and exhaustive runtime response conformance remain unverified. See API_DOCUMENTATION.md.
- 5.5.5 Continuous Integration: First Linux CI run succeeded on c8f9205, including fresh database migrations, regression floor/no-skips guard and integrity. See CONTINUOUS_INTEGRATION.md.
- 5.5.6 Final Technical Regression: All 967 local baseline cases validated, four fingerprints matched, eight migrations applied and 7/30/90-day Dashboard browser smoke passed. See FINAL_TECHNICAL_CHECKPOINT.md.

## 5.6 — Technical Checkpoint

Technical acceptance verified on 2026-12-07 at `c8f9205`: 967 local baseline cases passed across the clean-checkout and independent runs; first Linux CI succeeded; four historical fingerprints, eight applied migrations and Dashboard browser smoke passed. See FINAL_TECHNICAL_CHECKPOINT.md. Publication of this document establishes the technical checkpoint, not a production release.

## 6 — UI/UX (implemented and published)

Visual identity/design system; application shell and navigation; authentication and onboarding; dashboard/analytics; API Registry and Credentials; workflow editor and version management; executions and observability; account and workspace settings; responsive design and accessibility. Preserve all functional and permission contracts. Include user-reported persistent account menu and Sign out independent of page scrolling; keyboard/focus access and mobile layout. Address Settings validation/button states and stale notices, workflow publication feedback and read-only inspector, conflict recovery, endpoint JSON preview and other recorded UX backlog. Also correct endpoint cards at narrow widths, form label/id/name/autocomplete issues and default browser metadata. Exact design subject to review.

## 7 — QA & Release (engineering gates validated; academic release packaging)

7.1: 957/957 regular cases, six builds, unchanged API coverage, lint, audits and OpenAPI inventory passed at `ab267b8`. Phase 6 visual acceptance complete; subsequent bounded accessibility, performance and E2E checks passed (full audits remain outside that evidence). 7.2a: corrected Chromium run 3/3 passed (12.5 s), including workflow persistence and worker execution. 7.3: bounded security/performance/accessibility smoke, controlled reliability regression and transport/TLS correction validated locally; post-fix regular 957/957 and Chromium 6/6. 982 controlled distinct cases across runs; two external diagnostics separate. QA published as `fbf3dcb`. 7.4a local HTTPS Docker release build and smoke passed on 2026-12-07; 7.4b isolated PostgreSQL logical restore passed: 11/11 table fingerprints and counts matched, eight migrations and one completed execution preserved, source unchanged. No full disaster recovery claim. 7.5 consolidated technical/user manuals, data model, evidence and demo protocol published at `15cfb15`. 7.6 technical release prerequisites verified: CI #9 and #10 passed, ten consecutive successful runs observed, clean synchronized main, four secret-scanning alerts reviewed and handled per operator. Academic release `v1.0.0` is ready for final documentation commit, CI confirmation, annotated tag and GitHub Release publication. Independent user acceptance, public production hardening and academic approval remain open. See QA_RELEASE_VALIDATION.md.

Original quality scope (not a new implementation queue): Playwright browser E2E of core flows and negative authorization cases; replace or explicitly scope starter API E2E; performance/scalability measurements; production security review (TLS/reverse proxy, egress, resource/rate limits, credential provisioning, revocation limitations, logs); user acceptance/usability with target users; application Dockerfiles and deployable Compose configuration; deployment verification; technical and user manuals; backup/restore rehearsal; final release/demo. No production readiness assertion before evidence. Track full institutional guide, advisor rubric, research instruments/results and thesis in parallel throughout phases, not only at release.

---

# Historical roadmap (original planning snapshot, not current status)

# Nexus Technical Roadmap

This document describes the planned technical evolution of **Nexus** throughout the development of the final project.

---

## Table of Contents

- [Phase 1 — Foundation](#phase-1--foundation)
- [Phase 2 — Identity & API Registry](#phase-2--identity--api-registry)
- [Phase 3 — Workflow Design](#phase-3--workflow-design)
- [Phase 4 — Workflow Execution Engine](#phase-4--workflow-execution-engine)
- [Phase 5 — Asynchronous Processing](#phase-5--asynchronous-processing)
- [Phase 6 — Observability](#phase-6--observability)
- [Phase 7 — Quality & Release](#phase-7--quality--release)
- [Development Strategy](#development-strategy)

---

## Phase 1 — Foundation

**Status:** In Progress

The objective of this phase is to establish the technical foundation of the platform and provide a reproducible local development environment.

### Completed

- [x] Git repository configuration
- [x] pnpm monorepo structure
- [x] Next.js frontend application
- [x] NestJS backend application
- [x] Independent TypeScript worker
- [x] PostgreSQL development database
- [x] Redis development service
- [x] Docker Compose infrastructure
- [x] Initial backend modules
- [x] Initial frontend routes
- [x] Shared application shell
- [x] Root development scripts
- [x] Initial project documentation

### Remaining

- [ ] Final review of the initial development environment
- [ ] Initial project evidence and progress documentation

---

## Phase 2 — Identity & API Registry

**Status:** Planned

This phase will introduce user access management and the first functional domain of Nexus: centralized REST API registration and configuration.

### Identity

- [ ] User authentication
- [ ] Session and access management
- [ ] Workspace management
- [ ] Authorization foundation
- [ ] Protected application routes

### API Registry

- [ ] REST API registration
- [ ] API editing and removal
- [ ] Endpoint management
- [ ] HTTP method configuration
- [ ] Path parameter configuration
- [ ] Query parameter configuration
- [ ] Header configuration
- [ ] Request body configuration
- [ ] API authentication configuration
- [ ] Credential protection
- [ ] Endpoint testing

---

## Phase 3 — Workflow Design

**Status:** Planned

This phase will introduce the visual workflow-building experience and the internal representation used to describe orchestration flows.

### Visual Editor

- [ ] React Flow integration
- [ ] Visual workflow canvas
- [ ] Node creation and manipulation
- [ ] Edge creation and manipulation
- [ ] Node configuration interface

### Initial Node Types

- [ ] Trigger nodes
- [ ] HTTP Request nodes
- [ ] Condition nodes
- [ ] End nodes

### Workflow Model

- [ ] Workflow persistence
- [ ] Workflow loading and editing
- [ ] Workflow validation
- [ ] Directed Acyclic Graph validation
- [ ] Required-node validation
- [ ] Connection validation
- [ ] Workflow versioning foundation

---

## Phase 4 — Workflow Execution Engine

**Status:** Planned

This phase will implement the core execution logic responsible for interpreting and processing workflow definitions.

### Core Engine

- [ ] Workflow definition parser
- [ ] Execution lifecycle
- [ ] Execution context
- [ ] Start-node discovery
- [ ] Sequential node execution
- [ ] Next-node resolution
- [ ] Execution state management

### Node Execution

- [ ] HTTP request execution
- [ ] Condition evaluation
- [ ] Data mapping between nodes
- [ ] Previous-node output resolution
- [ ] Runtime variable resolution

### Reliability

- [ ] Error handling
- [ ] Failure state management
- [ ] Result persistence
- [ ] Node execution persistence
- [ ] Execution snapshots / workflow-version association

---

## Phase 5 — Asynchronous Processing

**Status:** Planned

This phase will separate workflow execution from normal API request processing and introduce background job processing.

### Queue Infrastructure

- [ ] BullMQ integration
- [ ] Redis-backed job queues
- [ ] Execution job creation
- [ ] Worker job consumption

### Background Execution

- [ ] Background workflow execution
- [ ] Execution status updates
- [ ] Retry policies
- [ ] Retry backoff configuration
- [ ] Failed job handling
- [ ] Execution progress reporting

### Scalability Foundation

- [ ] Worker concurrency configuration
- [ ] Multiple-worker compatibility
- [ ] Graceful worker shutdown
- [ ] Queue health checks

---

## Phase 6 — Observability

**Status:** Planned

This phase will provide visibility into workflow behavior, execution results, failures, and performance.

### Execution Monitoring

- [ ] Execution history
- [ ] Execution status visualization
- [ ] Node execution details
- [ ] Execution input and output inspection
- [ ] Error inspection
- [ ] Skipped-node visibility

### Metrics

- [ ] Execution duration metrics
- [ ] Node duration metrics
- [ ] Workflow success/failure statistics
- [ ] Dashboard metrics

### Real-Time Experience

- [ ] Execution progress polling
- [ ] Real-time execution updates
- [ ] WebSocket integration
- [ ] Live node status updates

---

## Phase 7 — Quality & Release

**Status:** Planned

This phase will focus on validating the system, improving reliability, completing documentation, and preparing the final release.

### Automated Testing

- [ ] Unit testing
- [ ] Workflow engine tests
- [ ] Graph validation tests
- [ ] Integration testing
- [ ] API integration tests
- [ ] End-to-end testing

### Validation

- [ ] User testing
- [ ] Usability validation
- [ ] Functional validation
- [ ] Security review
- [ ] Performance review

### Delivery

- [ ] Technical documentation
- [ ] User manual
- [ ] CI pipeline
- [ ] Automated build validation
- [ ] Deployment configuration
- [ ] Production deployment
- [ ] Final release

---

## Development Strategy

Nexus will be developed incrementally using **vertical slices** rather than completing the frontend, backend, or infrastructure in isolation.

A feature should progressively connect the layers required to deliver working behavior:

```text
Frontend
   │
   ▼
Backend API
   │
   ▼
PostgreSQL
   │
   ▼
Queue / Worker
   │
   ▼
External REST APIs
   │
   ▼
Execution Result
   │
   ▼
Observability
```

This approach allows architecture, integration points, and workflow behavior to be validated continuously throughout development.

---

## Roadmap Principles

The roadmap follows four core principles:

1. **Core functionality before advanced features**  
   The workflow design and execution path must be reliable before adding optional capabilities.

2. **Problem-driven technology adoption**  
   Technologies are introduced only when they solve a concrete architectural or product need.

3. **Continuous testing and documentation**  
   Testing evidence and technical documentation should evolve alongside implementation.

4. **Controlled scope**  
   Advanced capabilities such as AI assistance, parallel execution, OpenAPI import, and workflow templates remain secondary until the core MVP is complete.

---

## Current Milestone

The current objective is to complete **Phase 1 — Foundation** and establish a stable baseline for the next development stage.

At the end of this phase, Nexus should have:

- A working monorepo
- A running frontend
- A running backend
- An independent worker
- PostgreSQL and Redis infrastructure
- Initial backend modules
- Initial frontend routes
- Reproducible local setup
- Project documentation
- A documented technical roadmap


## 7.5 — Documentation consolidation (2026-12-07 AST)

Implementation/deployment checkpoint `147366c` pushed clean and received as intact Git archive. GitHub Actions #8 (`fbf3dcb`) and #9 (`147366c`) passed in 2m 9s each; #10 (`15cfb15`) passed in 2m 11s. All ten runs shown in the operator screenshot are green. Documentation checkpoint `15cfb15` was pushed and its clean local HEAD matched origin/main. The four GitGuardian detections were reviewed: two parser false positives and two deliberately synthetic test credentials; operator confirmed handling them. This is not a full history secret audit. Supersedes earlier pending CI statements for `fbf3dcb`, and earlier pending local deployment/recovery statements. See [consolidated evidence](RELEASE_EVIDENCE.md), [technical manual](TECHNICAL_MANUAL.md), [user manual](USER_MANUAL.md), [data model](DATA_MODEL.md), and [demo/acceptance protocol](DEMO_AND_ACCEPTANCE.md). Documentation prepared from exact checkpoint; independent acceptance, public production hardening, institutional guide/rubric and final thesis remain open. No code, schema, dependency or runtime changes in this documentation increment.
