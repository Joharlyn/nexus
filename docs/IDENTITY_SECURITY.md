# Nexus — Identity security hardening

Date: 2026-12-03. Published baseline d9a4ff5. Security changes remain uncommitted pending verification.

## 5.3.3a — Password byte policy and registration uniqueness

- bcrypt retains cost 12 and existing minimum of eight characters. Both DTOs and service enforce at most 72 UTF-8 bytes, avoiding silent truncation during registration or login. No trimming, normalization or truncation of passwords. Previously accepted oversized passwords may require a controlled password reset; no reset feature is introduced here.
- Registration normalizes email as before. The preflight read is advisory; a P2002 unique conflict at user insertion is returned as HTTP 409, without raw database diagnostics. Other transaction errors return safe HTTP 503. The existing transaction still creates user, workspace and OWNER membership together. No database schema change.
- New tests: five password policy/DTO tests and six service tests. Service tests simulate the insertion race and transaction errors; they do not prove rollback or concurrency against PostgreSQL real. A real isolated database race test remains to be done.
- JWT validation, session storage, credential policy, login timing, rate limits and broader diagnostic safety are separate increments. No production security certification is implied.

## Evidence carried forward

5.3.2 operator build passed; 5 resource-limit, 55 worker, 4 local network and 2 external TLS tests passed, no skips. Accumulated baseline 734 reproducible + 2 public diagnostics. Five reliability integrations and full security regression still required after transport change. No global workflow memory limit or deployment egress isolation implemented.


## 5.3.3b — JWT access-token validation

Operator validation of 5.3.3a: API build passed; 13 targeted tests and full 201/201 API regression (19 suites) passed. Accumulated 745 reproducible tests plus two external diagnostics. Registration race still requires real PostgreSQL validation.

- HS256 only, fixed issuer nexus-identity and audience nexus-api, 900-second lifetime and maximum age. The guard verifies signature before validating mandatory subject, email, issuer, audience, issued-at and expiration; optional not-before is checked. No clock tolerance in this single-server configuration. The guard accepts only a bounded compact Bearer token and propagates only identity; workspace permissions remain database-derived. Old tokens without new claims require re-login.
- JWT_SECRET must be at least 32 UTF-8 bytes and nonblank in every environment. Length is not entropy; use an independently generated random secret per deployment. Existing short local secrets need replacement before restarting the API. Do not commit or print actual secrets. Key rotation, session revocation, cookies, rate limiting and login timing remain separate work.
- Twelve new Jest tests exercise the actual JwtService and guard, including signed malformed claims, wrong algorithm/signature and expiry. The PostgreSQL observability fixture secret is lengthened. Full Nest build and Jest verification pending operator run. No migrations or runtime dependencies introduced. Reference: RFC 8725 (https://www.rfc-editor.org/rfc/rfc8725.html).

### 5.3.3b operator validation and 5.3.3c.1 browser session backend

- Operator confirmed JWT key byte length 64 (not entropy), API build and 12/12 JWT tests, 20 suites / 213 API tests. Baseline accumulated 757 reproducible + 2 external checks; not a fresh full regression.
- Introduce POST /auth/session (204, sets access token only in HttpOnly host-only SameSite=Strict cookie) and DELETE /auth/session (204, Max-Age=0, works for expired sessions). No token in browser session response body. JWT 900-second TTL retained; logout clears browser cookie but cannot revoke a copied stateless token. /auth/login retains explicit Bearer contract for CLI and existing frontend during migration.
- Cookie guard verifies the same JWT policy as Bearer, rejects duplicate/malformed cookie and simultaneous Bearer+session cookie, requires X-Nexus-Session: 1 and exact configured Origin for mutations; GET/HEAD may omit Origin but require header and reject mismatching Origin. Session creation/deletion use exact Origin and header independently of guard. CORS allows only exact configured origin with credentials and explicit headers; all API responses set no-store.
- NODE_ENV=development or test permits default http://localhost:3000; any other runtime requires explicit NEXUS_WEB_ORIGIN with canonical HTTPS origin. HTTPS uses __Host-nexus_session; HTTP local uses nexus_session. No Domain; Path=/; Secure in HTTPS. Production UI/API must be HTTPS and same-site; configure actual deployment separately. Local services must explicitly set NODE_ENV=development before restart. No real env values changed by installer.
- 12 new Jest tests prepared for cookie policy, guard and controller. Actual Nest HTTP/CORS integration and browser migration pending. HttpOnly prevents script reading the cookie, not authenticated requests from XSS. CSRF relies on strict origin, required header and browser CORS, not secrecy of the header. No refresh token, server-side revocation or session persistence beyond 15 minutes. Frontend still uses localStorage until next increment; SEC-04 remains open.
- References: https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html ; https://developer.mozilla.org/en-US/docs/Web/Security/Practical_implementation_guides/Cookies


### Phase 5.3.3c.2 — Browser client migration

Operator evidence for c.1: API build passed; 24/24 targeted tests and 225/225 API tests in 21 suites; no skips. The browser now uses a centralized credentialed request helper (include cookies, X-Nexus-Session: 1, no-store, reject redirects). Login expects 204 from POST /auth/session, logout expects 204 from DELETE /auth/session and does not claim success on failure. Legacy localStorage token is removed without reading it. API registry, credentials, workflows, editor, execution polling and analytics preserve their response-based 401 handling. No schema or dependency changes. Seven new helper tests; projected 69 web tests, 776 reproducible + 2 public diagnostics. Build, full regression and actual browser cookie/CSRF validation pending. Existing JWT lifetime remains 15 minutes; no refresh, revocation or cross-tab invalidation guarantee. HttpOnly does not prevent XSS from performing requests. Local API must use NODE_ENV=development and localhost; production requires HTTPS.

### Phase 5.3.3d — Identity HTTP and PostgreSQL integration

Operator validated c.2: Next.js production build, 7/7 targeted session tests and 69/69 web regression; source scan found only legacy token removal, no active localStorage/sessionStorage token storage. Accumulated 776 reproducible + 2 external diagnostics. Shared HTTP bootstrap configuration extracted without changing behavior to exercise actual CORS, cache policy, validation pipe and filter in Nest integration. Six opt-in Jest tests use dedicated loopback PostgreSQL (55432), actual Identity and API Registry modules and synthetic accounts; a Prisma query extension gates two real preflight reads before concurrent inserts. Tests cover exactly one user/workspace/OWNER, multibyte password denial, session cookie/Bearer, CORS preflight, CSRF against a real protected write, workspace isolation, expiry and logout. Synthetic records cleaned by generated names/email, not global deletes. No Redis or external network needed for this integration. Operator build and actual database tests pending; projected 231 API tests in 22 suites; 782 reproducible + 2 external diagnostics. Browser cookie enforcement and actual deployed HTTPS remain to be verified; copied JWT remains valid until expiry. No revocation or refresh tokens.

### Phase 5.3.3d — operator validation (2026-12-03)

API build and isolated HTTP/PostgreSQL integration passed 6/6; complete API regression passed 231/231 in 22 suites. Prior frontend build and 69/69 tests passed. Browser smoke evidence: Opera private window, login and authenticated Dashboard, HttpOnly nexus_session with SameSite Strict, legacy localStorage read null, document.cookie session check false, /auth/me HTTP 200 with credentialed CORS for localhost:3000 and no-store; authenticated reload, three Analytics ranges, API inventory (4), Mock detail (17 endpoints), credentials (4), workflows (12), valid Customer Sync graph. New run COMPLETED, three successful steps, 2.50 s, one recorded HTTP attempt, zero retries. Global history 79 total / 57 completed / 22 failed / 0 active. Logout screen shows empty cookie storage. The exact custom request header and final direct unauthenticated navigation are not independently visible in the captures; automated HTTP/client tests cover header policy. Post-run Dashboard aggregates not captured. One Network screenshot contains a session token; redact it before sharing or including evidence in academic reports. No production HTTPS browser test, revocation or refresh tokens. Accumulated 782 local/isolated tests plus two external TLS diagnostics (784); not a single joint regression.

## Final Phase 5.3 regression — 2026-12-03

All identity tests, real isolated registration/session HTTP/PostgreSQL integration, and overall API 256/256 and web 70/70 passed in joint regression. Earlier browser evidence remains valid for that tested build; no new browser session test after diagnostics changes. Auth quotas validated separately in INFRASTRUCTURE_SECURITY.md. No production HTTPS or token revocation proof. See SECURITY_VALIDATION.md.
