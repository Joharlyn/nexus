# Nexus HTTP API — OpenAPI 3.1

`openapi.json` documents 37 explicit operations across 24 paths and nine controllers. It is a static, versioned developer contract for Nexus itself, not a feature for importing external APIs. The base URL is `http://localhost:3001` in local development; production deployment must use its approved HTTPS origin. There is no global `/api` prefix in the current bootstrap.

## View and validate

From repository root, run `node scripts/check-openapi.cjs`. This checks controller route parity, unique operation IDs, path parameters, local references, security scheme names and basic success-response structure. It is not a complete OpenAPI specification validator or runtime response conformance suite. Open the JSON in a trusted local OpenAPI viewer if desired. No Swagger UI or documentation route is mounted on the API: the existing restrictive CSP, CORS, session and authentication policies remain unchanged. Do not upload real credentials or private payloads into a public editor.

## Authentication and scope

- Bearer: POST `/auth/login` returns a JWT. Send `Authorization: Bearer <token>` for protected endpoints.
- Browser: POST `/auth/session` sets the HttpOnly cookie; send `X-Nexus-Session: 1` and configured Origin on mutations. GET may omit Origin or use the configured value. Use only the correct environment-specific cookie (`nexus_session` locally, `__Host-nexus_session` under HTTPS). Never combine bearer and session cookie authentication. DELETE `/auth/session` expires the browser cookie but is not a global JWT revocation mechanism.
- Workspace identity is derived by the server. Credential CRUD and API deletion require OWNER; changing an API destination requires OWNER. Account/workspace settings enforce their own membership policy. Credential secret bodies are write-only.

## Important contract details

- Endpoint testing is explicit; non-GET tests require `confirmMutation: true`. A diagnostic with upstream HTTP 503 is still an HTTP 200 Nexus result. Network failures are represented by the outcome field; no blind retry.
- Workflow graph validation may return `valid: false` with issues. Saving and publishing use expectedRevision; only published versions can be executed. A stale revision requires reload. A draft copy requires a published source and no existing draft.
- Execution creation is asynchronous (201 returns persisted state, which can already be FAILED). When a queue result is ambiguous and a 503 contains `executionId`, inspect the saved execution rather than repeating POST.
- Analytics uses UTC ranges 7d/30d/90d, includes the partial current UTC day, and distinguishes unavailable metrics from zero.
- Errors are sanitized at the HTTP boundary. Non-sensitive domain diagnostics can contain additional fields; the queue ambiguity contract is separate.
- The root Hello World response is a starter route, not a readiness check. Historical execution snapshots and version JSON may differ from current graph contracts. Runtime rules such as graph reachability, exact scope, byte limits, forbidden headers, reference resolution and security admission checks are authoritative even where not expressible in JSON Schema.

## Evidence and limitations

Static route and payload review against the tracked controllers, DTOs, services, Prisma schema and shared contracts. Formal full-spec linting, live response sampling and browser acceptance remain separate tasks. Update the document whenever controller contracts change. No runtime dependency, migration, production docs route or generated secret is introduced.
