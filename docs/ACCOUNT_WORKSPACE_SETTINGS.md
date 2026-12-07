# Account and workspace settings — Phase 5.4.4

## Scope and current contracts

At checkpoint aabcaea566fd23aa14e68f7ce8f0bef6fdf1d220, Settings is a placeholder, WorkspaceModule has no controllers, and IdentityService.getProfile uses the authenticated user ID and returns a projected user and first membership (or null). GET /auth/me is guarded and no-store. Existing business modules use server-derived membership, not a workspace ID supplied by the browser.

### 5.4.4a — Authenticated read-only settings

Reuse GET /auth/me through sessionFetch. Display name, email, account ID and creation timestamp in UTC, and workspace name, slug, ID and OWNER/MEMBER role. Null membership is explicit. Validate and project responses; no hashes, tokens, credentials or raw errors displayed. GET only, no mutations or schema/dependency changes. Abort stale loads on unmount, fixed errors and explicit refresh, 401 redirect to sign in. Nine pure frontend contract cases. Local Next build, full web tests and browser acceptance pending.

### 5.4.4b — Proposed bounded editing

Evaluate display-name updates for the authenticated account and workspace display-name updates for current OWNER only. Use minimal DTOs, server-derived identity and membership, stable workspace slug and IDs; reject ambiguous membership for a workspace mutation rather than choosing an arbitrary target. Preserve email, password, role and all historical workflow/execution data. No email change, password reset/change, account deletion, invitations, role management, workspace switcher or billing in this increment. No new claims about multi-workspace support or global session revocation. Implement mutations only after verifying source contracts and add real isolated authorization/CSRF and persistence tests.

### Acceptance gates

Build, pure client and full web regression; isolated QA account shows correct profile/workspace and refresh, unauthorized access redirects, null/invalid/error states are covered by contract tests; mutation-specific tests if implemented. Main data untouched. Manual smoke separate from accumulated automated baseline.

### 5.4.4b — Bounded name editing (pending local validation)

5.4.4a operator evidence: Next.js production build passed, 9/9 settings cases, 114/114 frontend regression; six expected paths. New PATCH /settings/account and PATCH /settings/workspace accept only {name}, return 204, and reuse JwtAuthGuard and global whitelist validation. Names are trimmed, 2–100 Unicode code points, no C0/C1 control characters, raw length capped at 100. Account updates target authenticated user only. Workspace updates resolve at most two memberships in a serializable transaction, require exactly one OWNER membership and a matching owner predicate; serialization conflict maps to 409 without automatic retry. Workspace IDs, slug, user email, password, membership and historical data are not assigned by these mutations. No general multi-workspace support, name revision token or protection from sequential last-writer-wins edits. Existing read profile still uses first membership; backend denies ambiguous workspace edits. Browser uses minimal PATCH and authenticated GET after confirmation; ambiguous result blocks further saves until refresh. Refresh/navigation can discard unapplied name drafts; no new session storage. Six new HTTP/PostgreSQL cases and six pure client cases; projected API 327, web 120, accumulated 946 (944 reproducible + 2 external). Full local builds, tests and manual isolated acceptance pending.

## 5.4.4c — Settings acceptance checkpoint (2026-12-07; Git publication pending)

This checkpoint supersedes the pending/proposed validation notes above. Both NestJS and Next.js builds passed locally. Six real HTTP/PostgreSQL settings cases passed on the isolated database; API regression 327/327 in 34 suites and web regression 120/120, including 15/15 settings client cases. 5.4.4a contributed nine client cases; 5.4.4b contributed six client and six HTTP/PostgreSQL cases (21 total new cases). No new migration or dependencies. Automated cumulative baseline, not a fresh joint regression:

| Component | Cases |
| --- | ---: |
| Execution engine | 416 |
| API | 327 |
| Web | 120 |
| Worker | 58 |
| Database | 9 |
| Independent integrations | 14 |
| Reproducible subtotal | 944 |
| External HTTPS diagnostics | 2 |
| Total | 946 |

### Manual acceptance and database evidence

Ten browser acceptance stages passed using the isolated Registration QA OWNER account: authenticated information display; empty, whitespace-only and single-character names rejected on submission; Reset discarded Temporary Name without saving; account and workspace display names updated independently to Nexus Settings QA and Settings QA Workspace; both persisted after page reload and logout/login; direct unauthenticated Settings access redirected to login without displaying private information; identifiers, creation timestamp, email, slug and role stayed unchanged; original names restored and remained after Refresh. Real HTTP tests separately cover MEMBER and ambiguous membership denial, authenticated self-only changes, CSRF, invalid payload and missing membership cases. No separate MEMBER browser session was tested. Buttons may remain enabled for invalid edited values; rejection occurs at submission. No blocking functional issue was observed in the tested paths.

SQL before, during and after name changes confirmed the same account and workspace IDs, email registration-smoke-20261204@example.com, createdAt 2026-12-04 04:22:16.628, slug registration-qa-workspace-fd946338 and OWNER role. Final names: Nexus Registration QA / Registration QA Workspace. Restoration is of display names, not necessarily updatedAt timestamps. Existing isolated resources remained available in browser and final SQL counts: 1 API, 1 endpoint, 1 workflow, 3 versions, 3 executions, 9 steps. The three prior executions displayed their original 421/271/348 ms durations. Counts and availability are not a full content fingerprint of the isolated resources. Keep this synthetic fixture exclusively in the isolated database.

Main database final inventory: 2 users, 2 workspaces, 2 memberships, 4 APIs, 25 endpoints, 4 credentials, zero matching synthetic users. 12 workflow versions remain DRAFT, min/max revision 0. All four historical SHA-256 comparisons against the December 4 pre-migration reference passed again (432 rows; only new revision excluded from WorkflowVersion comparison):

| Entity | Count | SHA-256 |
| --- | ---: | --- |
| Workflow | 12 | 93a11528e2592ef448759e91f6b9ca1bbbf768e793c4a5f11067be36e41b864f |
| WorkflowExecution | 80 | c6f253c0994fd339acce2be7c624424470d894101df31a9d897f5742e1565bba |
| WorkflowExecutionStep | 328 | fbd7044017ee2db8db64e350bb51c0d1d10c602c31645fe29f722329b83e4117 |
| WorkflowVersion | 12 | addb2a2a24b8cfcdc0a729681c125117730f5aedcb2a40003bb17e90529014f4 |

This confirms the specified historical rows and inventory, not byte-for-byte identity of every main database table. No complete backup restoration test has been performed.

### Phase 6 UX backlog (observed during acceptance)

- Save name remains enabled on invalid changed input; provide consistent inline validation as the user edits, disable save for invalid or unchanged values, unify native and app messages while retaining server-side validation.
- Name updated. can remain visible while editing a new unsaved value; clear stale success/error messages appropriately, distinguish account/workspace feedback.
- User reported Sign out requires scrolling to the bottom of long pages (notably Dashboard). Make account/logout reachable independently of content scroll; proposed persistent sidebar/header and global account menu with initials, profile, workspace, role, Settings links and Sign out. Provide keyboard/focus and mobile access. Exact layout and design to be decided in phase 6, not implemented here.
- Retain earlier workflow lifecycle UX backlog (stale publish errors, raw published inspector JSON, conflict-specific reload action).

### Closure and continuity

5.4.4 functional acceptance complete, Git checkpoint pending. This documentation-only checkpoint checks the eight implementation postimages and three documentation pre/postimages; it does not rerun builds or database tests. Stage only the eleven expected settings paths, verify staged diff, commit and push main, then verify HEAD equals origin/main and clean working tree. Next 5.4.5 full functional scope validation and joint regression, then 5.5 code quality, 5.6 technical checkpoint, 6 UI/UX, 7 QA/release. Preserve existing scoped limitations (no account deletion, password/email management, invitations, role changes, multi-workspace switching or name revision CAS). Do not count manual checks or repeated test runs as additional automated cases.
