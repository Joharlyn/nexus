# Nexus — Continuous integration

Phase 5.5.5 validated: first GitHub Actions run succeeded on 2026-12-07 at c8f9205.

The workflow `.github/workflows/ci.yml` runs on pushes and pull requests to `main` and manual dispatch. It uses a GitHub-hosted Ubuntu 24.04 runner, Node.js 24.21.0 and pnpm 12.8.1, matching the locally validated toolchain. Both GitHub actions are pinned to full commit SHAs; checkout credentials are not persisted and token permissions are read-only. No repository secrets or deployment credentials are required.

PostgreSQL 17 and Redis 7 are disposable services created for each job, bound to the dedicated ports 55432 and 56379. The fixture database/user are `nexus_analytics_test` / `nexus_test`. The checked-in fixture password is deliberately synthetic and must never be reused for development or production. Service images are pinned to major release tags, not immutable digests. The runner and services are not a production deployment.

The workflow installs with the frozen lockfile, checks the OpenAPI inventory, applies committed migrations to the isolated fresh database and checks migration status, then runs `pnpm run verify`. That command generates Prisma, builds all six components, runs component/API tests, lint and both dependency audits. The test runner generates temporary test-only JWT and credential keys. The CI log guard requires at least 422 engine, 9 database, 58 worker, 128 web and 334 API tests, all passing with no skips, cancellations or TODOs, and at least 35 passing Jest suites. The working tree must remain clean.

The current floor is 951 tests. Increasing test counts is allowed; lowering a floor requires documented justification. The log guard is not an independent test harness and must be adapted if reporters change. The 16 independent diagnostic cases, actual Redis outage/recovery, external HTTPS, browser E2E, performance and deployment verification remain separate gates. Dependency audits require registry availability and reflect known advisories at execution time.

## Acceptance

Open the repository Actions tab and select the workflow for the exact new commit. Record the run URL, commit SHA, runner OS, migration result, six builds, test count, lint, both audits and final outcome. Do not mark the remote CI gate passed until an actual successful run is observed. A Windows clean worktree is prior evidence, not Linux CI evidence. No deployment is performed by this workflow.

## First successful run — 2026-12-07

[Run #1, verify job](https://github.com/Joharlyn/nexus/actions/runs/47922753647/job/146989882275): workflow 2m 8s, job 2m 3s; all visible steps passed, including migrations, frozen install, regression floor/no skips and repository integrity. Evidence is the operator screenshots, not expanded logs. See FINAL_TECHNICAL_CHECKPOINT.md.
