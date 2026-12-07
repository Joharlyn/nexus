# Nexus

**API Integration & Workflow Orchestration Platform**

Nexus enables software professionals to register REST APIs and endpoints, test requests, design visual workflows, publish immutable versions, execute them asynchronously, and inspect execution results, errors and analytics in a workspace.

## Project status

The core functional scope is implemented. The current engineering work is Phase 5.5.3 (reproducible tooling), followed by OpenAPI, CI, final technical regression, UI/UX and release validation. See [ROADMAP](docs/ROADMAP.md) and [academic traceability](docs/ACADEMIC_TRACEABILITY.md). This is not a claim of production readiness.

## Architecture

- `apps/web`: Next.js, React, Tailwind CSS, React Flow; browser session and visual workflow UI.
- `apps/api`: NestJS REST API; identity/workspaces, API registry, credentials, workflows, execution and observability.
- `apps/worker`: independent BullMQ worker; asynchronous execution with controlled outbound HTTP.
- `packages/database`: generated Prisma client and database adapters/contracts.
- `packages/execution-engine`: shared workflow execution and validation logic.
- `packages/secure-http`: shared outbound HTTP security policy and transport.
- PostgreSQL persists data; Redis backs execution queues. Local Docker Compose publishes infrastructure only on IPv4 loopback.

Node.js 24, pnpm 12.8.1, TypeScript 6.0.3, PostgreSQL 17 and Redis 7 are the current baseline. JWT authentication supports browser cookies and bearer access; credentials use AES-256-GCM. See the technical documents for limits and security policies.

## Getting started

Follow [local setup and verification](docs/LOCAL_SETUP.md) for environment templates, safe database setup, generated client, build order and isolated testing. Never commit private environment files or credentials.

From the repository root, after configuring the environment:

```sh
pnpm install --frozen-lockfile
pnpm run infra:up
pnpm run build
```

Apply migrations explicitly as described in the setup guide before starting the application. Use separate terminals:

```sh
pnpm run dev:api
pnpm run dev:worker
pnpm run dev:web
```

Browser: `http://localhost:3000`; API: `http://localhost:3001` (local defaults).

## Verification

With the dedicated migrated PostgreSQL test database available and its URL set, run `pnpm run verify`. This runs generation, six builds, the 951-test component baseline, lint and dependency audits. Additional fault-injection integrations, external HTTPS diagnostics, browser E2E, user evaluation and release evidence are separate gates. See [local setup](docs/LOCAL_SETUP.md).

## Author

**Joharlyn Steven Gonzalez Zabala** — Software Final Project / Graduation Project, ITLA.
