# Nexus — Local setup and reproducible verification

Current setup guide, validated on Windows and Linux CI. Historical tooling evidence: REPRODUCIBILITY_VALIDATION.md. For Docker delivery rather than development, see DEPLOYMENT.md.

## Prerequisites

Use Node.js 24 (validated locally: 24.21.0), pnpm 12.8.1, Git and Docker with Compose. Run commands from the root unless explicitly stated. Use the root `pnpm-lock.yaml` as the workspace application dependency lockfile; retain the web pnpm bootstrap lockfile until its removal is independently verified. Preserve `apps/api/prisma/migrations/migration_lock.toml`.

## Local application environment

Copy the root `.env.example` to `.env` only if the target does not already exist. Choose a local PostgreSQL password and preserve existing database credentials. Start infrastructure with `pnpm run infra:up`; check `pnpm run infra:status`. Never use `down -v`, reset or delete existing data.

Create private environment files only when absent. For `apps/api/.env`, configure `DATABASE_URL` for the local development database, `JWT_SECRET` (at least 32 UTF-8 bytes, random), `REDIS_HOST=127.0.0.1`, `REDIS_PORT=6379`, `PORT=3001`, `NODE_ENV=development`, `NEXUS_WEB_ORIGIN=http://localhost:3000`, and `NEXUS_CREDENTIAL_MASTER_KEY` (canonical Base64 of 32 random bytes). For `apps/worker/.env`, configure the same database, Redis settings, `NODE_ENV=development` and **the same** credential master key. In `apps/web/.env.local`, set `NEXT_PUBLIC_API_URL=http://localhost:3001`. Do not put secrets in the public frontend environment. URL-encode database passwords when necessary. Credential key rotation/recovery is not automatic; never replace an existing master key casually. See [key management](CREDENTIAL_KEY_MANAGEMENT.md). Local HTTP test exceptions should remain disabled outside dedicated fixtures.

## Installation, migration and build

1. Run `pnpm install --frozen-lockfile` from the root.
2. Review the target development database, back up existing data if applicable, then run `pnpm --dir apps/api exec prisma migrate deploy --config prisma7.config.ts` with the intended development `DATABASE_URL` configured in the API environment. This is an explicit operator operation, not part of the build. Do not use `migrate reset`.
3. Run `pnpm run build`. It generates the Prisma client (using a dummy nonworking URL solely for generation; does not migrate or connect), builds Database, Execution Engine, Secure HTTP, Worker, API and Web in that order. Generated clients and build artifacts remain ignored.
4. Start API, Worker and Web separately with `pnpm run dev:api`, `pnpm run dev:worker`, `pnpm run dev:web`.

## Isolated verification

The existing PostgreSQL fixture uses container `nexus-analytics-test`, database `nexus_analytics_test`, user `nexus_test`, loopback port `55432`, and `?schema=public`. Redis fixture: `nexus-reliability-redis-test`, loopback port `56379`. Use the dedicated containers; do not use the main database or Redis. Provision them separately and apply the eight committed migrations to the dedicated database before running tests. Supply `NEXUS_ANALYTICS_TEST_DATABASE_URL` in the current shell from the fixture credentials without printing it. Stop application processes that occupy the local test upstream port 4100. Do not run two suites against the same fixture concurrently.

`pnpm run test:api` refuses missing/incorrect database URLs, sets both database URL variables to the validated target in its child process, uses isolated Redis and generates ephemeral test-only secrets. `pnpm run test:components` runs the four non-Jest groups in child processes without the ordinary database URL. Environment changes do not persist in the parent shell. Neither command creates containers, migrates, resets or deletes databases; individual integration tests manage their own synthetic rows. Keep fault-injection opt-in disabled for normal verification.

| Command | Purpose |
|---|---|
| `pnpm run db:generate` | Generate Prisma client only |
| `pnpm run build` | Generate client and compile six components |
| `pnpm run test:components` | 422 engine + 9 database + 58 worker + 134 web cases = 623 |
| `pnpm run test:api` | 35 Jest suites, 334 cases, coverage |
| `pnpm run test` | Both groups, expected 957 regular cases |
| `pnpm run lint` | API and Web lint |
| `pnpm run audit:all` | Production and complete dependency audits |
| `pnpm run verify` | Build, component regression, lint and audits; fail on first nonzero exit |

The test commands expect built packages. Check reported counts and skipped tests, not just exit status. The 21 standalone integration/diagnostic cases (19 controlled, two external HTTPS checks), database integrity comparisons, real fault injection and browser E2E are separate verification gates. Never run Redis outage tests against normal infrastructure.

## Clean-checkout gate

Use a separate Git worktree or fresh clone of the published tooling checkpoint. Do not copy node_modules, generated clients, builds or real `.env` files. Supply only synthetic test configuration and the existing isolated test database URL in the shell. Install with `pnpm install --frozen-lockfile`, set `NEXT_PUBLIC_API_URL=http://localhost:3001` for the web build, and run `pnpm run verify`. Record build/test counts, coverage, audits and working-tree status. This proves clean source reproducibility on the tested platform only; CI and deployment are separate gates.

## Line endings

Git's LF-to-CRLF working-copy warnings on Windows are not lint failures. Avoid bulk normalization during this increment; establish an explicit `.gitattributes` policy only after reviewing its effect on tracked files. Do not change the Prisma migration lock or previously applied migration files.

## Browser E2E

See [QA release validation](QA_RELEASE_VALIDATION.md). Use `pnpm run test:e2e` after installing Chromium and building with the localhost API URL. The runner provisions separate disposable infrastructure; it never uses normal data.


## 7.5 — Documentation consolidation (2026-12-07 AST)

Implementation/deployment checkpoint `147366c` pushed clean and received as intact Git archive. GitHub Actions #8 (`fbf3dcb`) and #9 (`147366c`) passed in 2m 9s each; #10 (`15cfb15`) passed in 2m 11s. All ten runs shown in the operator screenshot are green. Documentation checkpoint `15cfb15` was pushed and its clean local HEAD matched origin/main. The four GitGuardian detections were reviewed: two parser false positives and two deliberately synthetic test credentials; operator confirmed handling them. This is not a full history secret audit. Supersedes earlier pending CI statements for `fbf3dcb`, and earlier pending local deployment/recovery statements. See [consolidated evidence](RELEASE_EVIDENCE.md), [technical manual](TECHNICAL_MANUAL.md), [user manual](USER_MANUAL.md), [data model](DATA_MODEL.md), and [demo/acceptance protocol](DEMO_AND_ACCEPTANCE.md). Documentation prepared from exact checkpoint; independent acceptance, public production hardening, institutional guide/rubric and final thesis remain open. No code, schema, dependency or runtime changes in this documentation increment.
