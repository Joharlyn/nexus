# Nexus — Safe diagnostics and error handling

## 5.3.5a — API error boundary

Global HTTP filter extends the established credential filter. Auth routes return fixed status-specific messages including 429; preserve Retry-After, cookie and CORS contracts. Unexpected exceptions and explicit 5xx responses outside credential routes return fixed messages, no stack/cause/raw payload; boundary logging contains only static HTTP status. Unknown-route 404 does not echo request URL. Credential policy unchanged. The typed queue-outcome exception explicitly projects only a bounded persisted execution ID and the existing fixed 503 message, avoiding blind recreation; status and response shape retained.

Deliberate non-auth/non-credential 4xx diagnostics remain compatible with the workflow editor. This increment does not guarantee arbitrary 4xx payload safety outside sensitive routes (including framework-mapped parser errors), nor redact other loggers, execution storage, user-controlled workflow data or historical rows. Next increment will review persisted execution diagnostics and parser/validation boundaries. No dependency/schema/env changes. Six HTTP tests prepared, full Nest execution pending.

5.3.5a operator validation: API build, 34 focused and 252 full API tests (26 suites) passed.

## 5.3.5b — Execution diagnostic boundary

Only internally created safe step errors are trusted for persisted messages. Unexpected exceptions, even externally constructed StepExecutionError instances, are mapped to static messages; typed workflow/HTTP/condition validation errors become category-level diagnostics. Transport errors never copy message or cause; outbound policy uses a shared typed class. HTTP failure reason phrases are discarded, numeric status and intentional response body/headers preserved for public requests. Existing authenticated response redaction is unchanged. Retry classification, attempt limits, timing, compensation and claim semantics remain unchanged. Failed attempt persistence gets fixed messages and stops further requests. Worker job callback converts engine rejection to a static error without cause before BullMQ records it; worker logging does not echo raw identifiers or errors. Shutdown rejection is handled.

Scope: only new execution errors and the worker job callback are addressed; no historical rows modified; public response data (including headers/body and successful reason phrase), inputs, configured URLs and snapshots remain intentional product data, not a secret store. Driver/library-managed logging, historical reads and arbitrary API 4xx parser/validation messages still require review. No schema, dependencies or env changes. Four new engine tests and three worker tests; existing assertions updated to the new diagnostic contract without removing behavior checks. Full operator validation pending.

5.3.5b operator validation (2026-12-03): engine, worker, API and web builds passed; 408 engine, 58 worker, 252 API (26 suites), 70 web, four network and five HTTP resource integration tests passed. Accumulated 811 reproducible + two previously verified external HTTPS diagnostics (813 total); database and remaining reliability integrations not rerun in this increment.

## 5.3.5c — Parser and DTO error boundary

Register the existing Express adapter parsers ahead of a four-argument error middleware, before Nest maps parser exceptions to HTTP errors. Retain normal adapter parser defaults, including body size and urlencoded options; no new parser dependency. Replace parser exception data with fixed HTTP status/message and discard original error/cause. Existing global filter still applies sensitive auth/credential messages, CORS and no-store. DTO validation retains whitelist, forbidNonWhitelisted and transformation; fixed 400 response, no reflected unknown property names, values or validator strings. Intentional domain 4xx diagnostics and typed queue recovery contract remain unchanged. Four additional HTTP tests extend the existing exception suite: malformed JSON, oversized/unsupported encoding, DTO rejection, and valid JSON/form input after failures. Full Nest/Jest validation pending; projected API 256 tests in 26 suites, 815 reproducible + two external (817 total).

Residual scope: historical errors and arbitrary workflow input/output/URL data are not retroactively redacted; deliberate domain validation can still reference user-provided node identifiers. Library-managed logging and public deployment protections require separate review. Do not claim all secrets or all logs are sanitized.

## Phase 5.3.5c operator validation and joint regression

2026-12-03: API build, ten targeted exception tests, 256 API tests in 26 suites passed. Malformed ordinary JSON, oversized/unsupported encoding, invalid DTO fields and normal JSON/form input after failures verified. Joint final regression passed 817/817 including all five reliability and nine local network/resource tests; see SECURITY_VALIDATION.md. No new historical sanitization or final browser smoke; public-release residuals remain.
