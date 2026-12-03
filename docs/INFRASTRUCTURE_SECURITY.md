# Nexus — Infrastructure security

## Phase 5.3.4a — local database and queue port isolation

Date: 2026-12-03. Previous published baseline d9a4ff5.

The existing Compose file publishes PostgreSQL and Redis on all host addresses. Restrict both host mappings to 127.0.0.1, retaining container names, images, environment interpolation, health checks, named volumes and internal ports. This is a development deployment configuration, not production network isolation. Host processes continue to connect via IPv4 loopback; existing localhost clients must be checked after recreation.

Operator procedure: stop web/API/worker, ensure no active executions, record existing named-volume mounts, check Docker Engine version (28.0.0 or newer recommended; older releases have a documented same-L2 exposure caveat), validate with docker compose config --quiet, then docker compose up -d --wait postgres redis. Compose recreates changed services and preserves mounted volumes. Never use down -v, volume rm, or reset the database. Test containers are not part of this change. Verify docker compose ps, docker port nexus-postgres, docker port nexus-redis, matching mounts, Redis PING and PostgreSQL health; then check application connectivity. Do not print expanded Compose configuration or environment secrets.

No runtime dependency or schema changes. Installer does not run Docker or recreate containers; actual port bindings and health are pending operator validation. No assertion of protection against local processes, custom routing, firewall bypass or unsupported Docker versions. API and web listeners, production TLS/reverse proxy, distributed request limits and deployment egress rules are separate work.

References: https://docs.docker.com/engine/network/port-publishing/ and https://docs.docker.com/reference/cli/docker/compose/up/

## Phase 5.3.4a — operator validation

Docker Engine 29.9.3; Compose validation passed. Initial concurrent recreation failed on TCP 6379; no listener was detected afterward. Sequential startup succeeded; both main containers healthy, both original named volumes still mounted, all four published ports restricted to IPv4 loopback, Redis PING and both main TCP checks passed. Exact cause of the transient conflict unknown. Application data verification follows at smoke test.

## Phase 5.3.4b — HTTP server and environment hardening

API listens on 127.0.0.1 only; PORT is a strict decimal TCP port (default 3001). Web dev and start scripts bind to 127.0.0.1; continue using localhost:3000 and localhost:3001 as browser-facing origins. Existing explicit NODE_ENV and NEXUS_WEB_ORIGIN rules remain in effect; no .env files edited. Express proxy trust disabled; forwarded addresses must not be used for rate limiting until deployment trust boundaries are designed. API request/header/keep-alive timeouts are 30/10/5 seconds, respectively; these are Node server receive/idle settings, not handler deadlines or exact wall-clock enforcement. Existing body parser limits unchanged. API adds nosniff, frame denial, no-referrer, restrictive data-only CSP and removes X-Powered-By, preserving no-store and credentialed CORS. Next adds nosniff, frame denial, no-referrer and disables X-Powered-By. No full frontend CSP or HSTS yet: production TLS and proxy configuration require separate validation; local HTTP intentionally stays available. Loopback-only listeners assume a same-host reverse proxy for future deployment; not a containerized deployment contract. No new dependencies or migrations. Five Nest/Supertest tests prepared; operator execution and actual listening sockets/headers remain pending. Authentication rate limiting is next. See https://nodejs.org/api/http.html and https://nextjs.org/docs/app/api-reference/config/next-config-js/headers.


## Phase 5.3.4b — operator validation

API and Next builds passed; 5/5 targeted HTTP tests, 236/236 API tests in 23 suites (including isolated PostgreSQL), 69/69 web tests. Git diff confirms only dev/start script changes in the web manifest; no dependency change. Actual listener/header smoke checks remain pending. Accumulated 787 reproducible tests plus two external diagnostics.

## Phase 5.3.4c — authentication rate limiting

Single-process fixed-window rate limiter, reserved synchronously in a method guard before DTO validation and IdentityService. POST /auth/login and POST /auth/session share independent budgets of 30 requests per socket IP and 10 per normalized email per 15 minutes. POST /auth/register has a separate 10 per IP budget. All admitted attempts count, including successful authentication and parsed invalid DTOs; browser origin checks still apply inside the controller. Requests rejected by the parser are outside this guard. Uses actual socket peer address (never forwarded headers), monotonic time and SHA-256 email identifiers (pseudonymous, not anonymous). No passwords, tokens or raw email addresses stored. Unknown/malformed email still consumes IP budget; bounded map (10000 entries), lazy expiry sweep, no eviction of live buckets; new keys fail closed at capacity. Rejection returns static 429 and integer Retry-After; no retry performed automatically, no account existence lookup. Logout, preflight, authenticated reads and workflow polling are unaffected. Frontend shows static rate-limit message without interpreting error payloads. No dependency, schema, Redis or env changes.

Limitations: local single-instance only. Counters reset on restart, not distributed or persistent; fixed windows permit bursts across expiry, account limit can cause temporary targeted denial of service, and all local clients share IP limits. Invalid-origin session attempts may consume quota before the controller rejects them. This does not replace parser/connection/edge protection, MFA or deployment-specific proxy trust. Before public or replicated deployment use distributed atomic counters, carefully scoped proxy trust and additional abuse controls. Thresholds are project defaults, not OWASP-mandated values. See https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html#login-throttling.

Seven deterministic policy tests, three Nest/Supertest HTTP tests using real routes with mocked IdentityService, one web helper test prepared. Operator build and tests pending. Projected 246 API / 70 web / 798 reproducible + 2 external diagnostics. Existing isolated PostgreSQL identity suite must pass unchanged; actual local listener, browser and infrastructure checks follow.

## Phase 5.3.4c/d — operator validation

API/web builds, 10/10 targeted API tests, 246/246 API in 25 suites and 70/70 web passed. Live Windows listeners on 127.0.0.1 ports 3000, 3001, 5432 and 6379 only. Local diagnostic passed HTTP security headers, unauthenticated rejection, CORS and missing session header denial, ten 401 then 429 with Retry-After 900, logout after quota exhaustion. No synthetic accounts created. Browser inventory 4 APIs, 4 credentials and 12 workflows preserved; Customer Sync completed in 2.42 s, 3/3 successful, one HTTP attempt, zero retries. Global history 80/58/22/0. Dashboard before this run 50 executions, 35 completed, 15 failed, 70% success, 669 ms, 65 attempts, 14 retries, 6 recovered, 51/81 coverage. Post-run Dashboard not captured. Final login screen visible, direct URL navigation not independently shown. Git unchanged by diagnostic. Accumulated 798 reproducible + 2 external checks, not one fresh joint regression. Local controls only, production TLS/proxy/distributed quota/egress pending.

## Final Phase 5.3 regression — 2026-12-03

At final regression start all four loopback port mappings remained present; main data containers healthy. Dedicated test Redis safely recreated from a nonempty state and checked PONG/0 before integration. Five builds and 817 tests passed. Final container/status review after the full run not yet supplied. Earlier live HTTP and functional smoke remain separate evidence. Local infrastructure validation is not production deployment acceptance; see SECURITY_VALIDATION.md.
