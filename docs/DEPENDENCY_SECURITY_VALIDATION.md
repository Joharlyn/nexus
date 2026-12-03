# Nexus — Phase 5.1.1 dependency security remediation and validation

Date: 2026-12-03. Base published checkpoint: `76587ae` on `main`. This report records operator terminal output and browser screenshots, not a new independent security assessment. Commit/push of this remediation remains pending until confirmed by Git.

## Remediation

Production advisory count observed in successive `pnpm audit --prod` runs: 21 → 12 (Next.js) → 11 (Prisma/NestJS) → 9 (first overrides) → 1 (Prisma peer resolution aligned) → 0 (body-parser). Final repeat audit: `No known vulnerabilities found`. Initial severity: 3 critical, 6 high, 10 moderate, 2 low. The full audit, first captured after production remediation, reported 36 additional advisories (2 critical, 9 high, 18 moderate, 7 low). Removing unused `@nestjs/mau` and applying four further overrides reduced this to 4 moderate (88.9% reduction); no critical/high/low remain in that full report. These are separate audit scopes/baselines, not an initial combined total. No advisories were suppressed.

| Component | Previous resolved version | New version |
|---|---|---|
| next / eslint-config-next | 16.3.8 | 16.4.5 |
| prisma / @prisma/client / @prisma/adapter-pg | 7.10.0 | 7.10.1 |
| @nestjs/common, core, platform-express, testing | 12.1.2 | 12.6.3 |
| express | 5.2.1 | 5.3.0 |
| body-parser | 2.3.0 | 2.4.0 |

Prisma CLI is now explicitly a devDependency of both API and Database, resolving the previous optional peer mismatch. `pnpm -r why prisma` confirmed one version (7.10.1), two peer-context instances; no need to force deduplication. Generated client regenerated using existing prisma7.config.ts; schema unchanged and no migrations required. Removed @nestjs/mau 0.2.8, previously a development deployment tool; deployment remains a release task. Retain pnpm 12.8.1. Local Node reported v24.21.0.

Eight narrow overrides in pnpm-workspace.yaml: cross-spawn 7.1.0 (vulnerable 7.x range), @prisma/config@7.10.1>effect 3.22.1, qs 6.16.1 (6.16.0), body-parser 2.4.0 (vulnerable 2.x range), handlebars 4.7.10 (vulnerable 4.x range), fast-uri 3.1.9 (vulnerable 3.x range), zod 4.6.6 (vulnerable 4.x range), terser 5.51.3 (vulnerable 5.x range). Revisit overrides when upstream supports corrected versions; do not remove without re-audit and regression.

## Residual risk — Phase 5.5 follow-up

Four moderate advisories remain in the full audit but are not reported by the production-only audit. They are associated with development tooling in the reported paths. Do not declare the full audit clean. The agreed decision is to defer risky major-version transitive overrides until compatibility can be evaluated in Phase 5.5. Track and reassess before release; no ignore rules.

| Advisory | Package / affected installed versions | Fixed minimum in report |
|---|---|---|
| GHSA-g3hv-75wg-m249 | minimatch 9.0.9, 10.2.6 | 11.0.1 |
| GHSA-c859-jr93-m5j4 | minimatch 9.0.9, 10.2.6 | 11.0.8 |
| GHSA-3g3m-2fjr-6pw4 | glob 10.5.0, 13.0.6 | 13.0.7 |
| GHSA-qxr8-q827-836c | glob 13.0.6 | 14.0.6 |

The existing minimatch 3.1.5 is outside these reported affected ranges. Known lint baseline remains unchanged: API Oxlint 0 errors/1 warning (optional parameter); web ESLint 23 errors/2 warnings (17 require imports in intentional CommonJS tests, 3 synchronous setState in effects, 3 JSX escaping errors, 1 missing hook dependency, 1 unused variable). ESLint exits 1. Address in Phase 5.5 or earlier when touching affected code. Deprecation warnings are not proof of vulnerabilities. No broad lint rule disabling or audit exclusions.

## Final automated validation

Final operator output: frozen lockfile install succeeded without resolution, Prisma schema valid and generated client 7.10.1, all five builds succeeded. API Jest coverage run includes isolated PostgreSQL integration (17 suites, 175 tests). Engine 396, Database 9, Worker 6, Web 62; total 648/648, no failures or skips reported. Final audit repeated: production 0; complete 4 moderate. Both linters executed; known lint findings above. `git diff --check` showed only line ending warnings; no generated coverage files in status. No runtime source changes shown in Git status for this subphase.

Coverage baseline (API only, Jest `test:cov --runInBand`): statements 73.37%, branches 69.97%, functions 75.00%, lines 73.05%. Lines by module: Observability 98.19%, Credentials 83.33%, Workflow 82.22%, Execution 66.23%, API Registry 52.77%, Identity 52.08%, Prisma 50%, Workspace 0%. Key files: execution-queue.service.ts 26.66%, execution.service.ts 81.66%, identity.service.ts 41.02%. Controllers/DTOs with zero coverage warrant real HTTP/E2E testing. Proposed nonbinding API targets: 85% statements/functions/lines, 80% branches; prioritize meaningful behavior, not percentages. This is not monorepo-wide coverage or an ITLA mandate.

## Browser smoke evidence

Screenshots from 2026-12-03 show login and authenticated dashboard, API registry (4 APIs), detail of Nexus Retry Mock API (17 endpoints), Credentials (4 metadata records; secrets hidden), valid saved Customer Sync Workflow (Start → GET DummyJSON /products → End), completed execution (580 ms, 3 successful steps, zero failed/skipped, one recorded HTTP attempt and zero retries), historical executions page and updated dashboard. Settings loads but is an unimplemented placeholder. The smoke check is read-oriented plus one successful workflow, not CRUD or credential-injection E2E validation, production deployment or independent user evaluation. Payload content and refresh-click mechanics not separately established by the visible screenshots.

Seven-day UTC cohort 2026-11-27 through 2026-12-03; before snapshot approximately 17:50 UTC, run at 17:52 UTC, after snapshot approximately 17:53 UTC:

| Metric | Before | After |
|---|---:|---:|
| Total executions | 47 | 48 |
| Completed | 32 | 33 |
| Failed | 15 | 15 |
| Success rate | 68.1% | 68.8% |
| Average duration | 633 ms | 631 ms |
| Active within period | 0 | 0 |
| HTTP attempts | 62 | 63 |
| Retries | 14 | 14 |
| Recovered steps | 6 | 6 |
| History coverage | 48/78 (61.5%) | 49/79 (62.0%) |
| Unavailable histories | 30 | 30 |

Eight projected metric values match. After: 37 executions on Dec 3, 8 steps with multiple attempts, 0 invalid histories, 2 failed after retry, 12 terminal failures, 0 open histories; Customer Sync first in recent list with 5 runs, 0 failed in period. Historical list: 77 total, 55 completed, 21 failed, 1 running/pending. This is consistent with the prior historical orphan outside the 7d window, not proof of its ID from aggregate counts alone. No manual mutation or requeue of that record.

## Acceptance and limitations

Phase 5.1.1 technical acceptance complete in the local environment with explicitly deferred development advisories and lint debt; documentation/commit/push still need operator confirmation. No claim of complete security, exploitation testing, load testing, clean-install-from-empty-store validation or production readiness. Preserve local-only access until outbound network policy, resource bounds, authentication and deployment controls are addressed. Phase 5.2 next: atomic claim, queue/database consistency, interruption/reconciliation, duplicate delivery and failure diagnostics. Do not blindly replay external side effects. Phase 5.5: remaining glob/minimatch advisories, lint and tooling; Phase 5.6 final technical validation; Phase 7 actual release/user evaluation. Continue thesis/manual in parallel.


## Subsequent checkpoint confirmation

Operator terminal confirmed Phase 5.1.1 commit `49bbcf3` (main and origin/main, clean tree) on 2026-12-03. Earlier publication-pending statements describe the report's original time. Phase 5.2 subsequent audit again reports zero known production advisories and four moderate development advisories; lint baseline unchanged. See EXECUTION_RELIABILITY.md. No general security certification.

## Phase 5.3 regression — 2026-12-03

Operator repeated frozen install, Prisma validation/generation, five builds and 817 tests (815 local/isolated + two external). Production-only audit again reported no known vulnerabilities; full audit still four moderate development advisories (same glob/minimatch IDs). No dependency remediation in this increment. Web lint exited 1 (26 errors, 2 warnings), API 0 errors/3 warnings. Defer compatible remediation and lint debt to Phase 5.5; see SECURITY_VALIDATION.md.
