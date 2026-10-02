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
