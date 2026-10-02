# Nexus

> **API Integration & Workflow Orchestration Platform**

Nexus is a web platform designed for software professionals to register REST APIs, build visual integration workflows, execute them asynchronously, and inspect execution status, results, duration, and errors from a centralized environment.

---

## Table of Contents

- [Project Status](#project-status)
- [Architecture](#architecture)
- [Repository Structure](#repository-structure)
- [Backend Modules](#backend-modules)
- [Frontend Routes](#frontend-routes)
- [Technology Stack](#technology-stack)
- [Requirements](#requirements)
- [Environment Setup](#environment-setup)
- [Installation](#installation)
- [Running the Project](#running-the-project)
- [Local Services](#local-services)
- [Development Approach](#development-approach)
- [Technical Roadmap](#technical-roadmap)
- [Author](#author)

---

## Project Status

Nexus is currently in the **initial development and infrastructure setup phase**.

### Current Progress

- [x] pnpm monorepo configured
- [x] Next.js frontend application
- [x] NestJS backend application
- [x] Independent TypeScript worker
- [x] PostgreSQL development database
- [x] Redis development service
- [x] Docker-based local infrastructure
- [x] Initial backend modules
- [x] Initial frontend routes
- [x] Shared application shell
- [ ] Authentication and identity management
- [ ] API Registry implementation
- [ ] Visual Workflow Builder
- [ ] Workflow Execution Engine
- [ ] Asynchronous job processing with BullMQ
- [ ] Execution observability and metrics
- [ ] Automated testing and deployment pipeline

---

## Architecture

Nexus follows a modular architecture with separate frontend, backend, worker, and infrastructure responsibilities.

```text
                        ┌──────────────────────┐
                        │       Frontend       │
                        │   Next.js / React    │
                        └──────────┬───────────┘
                                   │
                              REST / WS
                                   │
                                   ▼
                        ┌──────────────────────┐
                        │     Backend API      │
                        │       NestJS         │
                        └──────┬────────┬──────┘
                               │        │
                    ┌──────────┘        └──────────┐
                    ▼                              ▼
            ┌───────────────┐              ┌───────────────┐
            │  PostgreSQL   │              │ Redis / Queue │
            └───────────────┘              └───────┬───────┘
                                                   │
                                                   ▼
                                          ┌────────────────┐
                                          │     Worker     │
                                          │ Workflow Engine│
                                          └───────┬────────┘
                                                  │
                                                  ▼
                                         ┌─────────────────┐
                                         │ External REST   │
                                         │      APIs       │
                                         └─────────────────┘
```

The backend is designed as a **modular monolith**, while workflow execution is separated into an independent worker process to support asynchronous processing and future horizontal scaling.

PostgreSQL acts as the primary persistent data store, while Redis is reserved for job queues and short-lived execution coordination.

---

## Repository Structure

```text
nexus/
│
├── apps/
│   ├── web/                  # Next.js frontend
│   ├── api/                  # NestJS backend
│   └── worker/               # Background TypeScript worker
│
├── packages/                 # Shared packages and domain logic
├── docs/                     # Technical documentation
│
├── docker-compose.yml        # Local infrastructure
├── pnpm-workspace.yaml       # Monorepo workspace configuration
├── .env.example              # Environment variable template
├── package.json
└── README.md
```

---

## Backend Modules

The initial NestJS application is divided into the following functional modules:

- **Identity** — authentication, users, roles, and access control
- **Workspace** — workspace-level organization and configuration
- **API Registry** — REST APIs, endpoints, credentials, and related configuration
- **Workflow** — workflow definitions, nodes, edges, and validation
- **Execution** — workflow execution lifecycle and state management
- **Observability** — execution history, logs, errors, metrics, and diagnostics

These modules establish the initial boundaries of the backend and will be expanded incrementally during development.

---

## Frontend Routes

The initial application shell contains the following routes:

| Route | Purpose |
|---|---|
| `/dashboard` | General platform overview |
| `/apis` | API Registry |
| `/workflows` | Workflow management and visual editor |
| `/executions` | Execution history and observability |
| `/settings` | Workspace and application configuration |

The routes currently serve as the structural foundation for the main Nexus modules.

---

## Technology Stack

### Frontend

- **Next.js**
- **React**
- **TypeScript**
- **Tailwind CSS**

### Backend

- **NestJS**
- **TypeScript**
- **REST API**

### Infrastructure

- **PostgreSQL**
- **Redis**
- **Docker**
- **Docker Compose**

### Package Management

- **pnpm Workspaces**

### Planned Core Technologies

- **Prisma ORM**
- **BullMQ**
- **React Flow**
- **WebSockets**
- **Jest**
- **Supertest**
- **Playwright**
- **GitHub Actions**

---

## Requirements

Before running Nexus locally, install:

- **Node.js 24 LTS**
- **pnpm**
- **Docker Desktop**
- **Git**

Verify the main tools:

```bash
node --version
pnpm --version
docker --version
docker compose version
git --version
```

---

## Environment Setup

Create a `.env` file in the project root using `.env.example` as the template.

Example:

```env
POSTGRES_USER=nexus
POSTGRES_PASSWORD=your_password_here
POSTGRES_DB=nexus

POSTGRES_PORT=5432
REDIS_PORT=6379
```

> **Important:** Never commit the real `.env` file to version control.

---

## Installation

Clone the repository and install workspace dependencies:

```bash
git clone <repository-url>
cd nexus
pnpm install
```

Start the local infrastructure:

```bash
docker compose up -d
```

Verify that PostgreSQL and Redis are healthy:

```bash
docker compose ps
```

Optional direct checks:

```bash
docker exec nexus-postgres pg_isready -U nexus -d nexus
docker exec nexus-redis redis-cli ping
```

Expected Redis response:

```text
PONG
```

---

## Running the Project

Run each application from the project root in a separate terminal.

### Frontend

```bash
pnpm --dir apps/web dev
```

### Backend API

```bash
pnpm --dir apps/api start:dev
```

### Worker

```bash
pnpm --filter @nexus/worker dev
```

---

## Local Services

| Service | Address |
|---|---|
| Frontend | `http://localhost:3000` |
| Backend API | `http://localhost:3001` |
| PostgreSQL | `localhost:5432` |
| Redis | `localhost:6379` |

---

## Development Approach

Nexus is being developed incrementally using **vertical slices**.

Rather than completing the entire frontend or backend independently, features will progressively connect the main layers of the system:

```text
Frontend
   │
   ▼
Backend
   │
   ▼
Database
   │
   ▼
Queue / Worker
   │
   ▼
External API
   │
   ▼
Execution Result
```

This approach allows architecture, integration points, and workflow behavior to be validated throughout development instead of only at the end.

---

## Technical Roadmap

The project is organized into the following technical phases:

1. **Foundation**
   - Monorepo
   - Development environment
   - Frontend, backend, and worker
   - PostgreSQL and Redis
   - Initial modules and routes

2. **Identity & API Registry**
   - Authentication
   - Workspaces
   - REST API registration
   - Endpoint configuration
   - Credentials

3. **Workflow Design**
   - Visual workflow editor
   - Nodes and edges
   - Workflow persistence
   - DAG validation

4. **Workflow Execution Engine**
   - Execution context
   - HTTP request nodes
   - Conditions
   - Data mapping
   - Execution state

5. **Asynchronous Processing**
   - BullMQ
   - Redis job queues
   - Worker processing
   - Retry policies

6. **Observability**
   - Execution history
   - Node execution details
   - Logs
   - Errors
   - Metrics
   - Real-time updates

7. **Quality & Release**
   - Unit testing
   - Integration testing
   - End-to-end testing
   - User validation
   - Documentation
   - Deployment

A more detailed roadmap will be maintained in `docs/ROADMAP.md`.

---

## Author

**Joharlyn Steven Gonzalez Zabala**

Software Final Project / Graduation Project
