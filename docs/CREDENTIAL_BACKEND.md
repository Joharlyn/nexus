# Credentials backend — Phase 3.4

All routes require the existing JWT guard and OWNER role in the current workspace, selected using the same membership convention as the other V1 modules. Workspace and destination are derived from server-owned API metadata. No secret retrieval route exists. Successful responses have Cache-Control: no-store and contain explicit metadata only (delete returns a message). No ciphertext, revision or secret is exposed. Names are metadata; do not put secrets in names.

| Method | Route | Input | Success |
| --- | --- | --- | --- |
| POST | /credentials | {name, apiId, secret} | 201 metadata |
| GET | /credentials | optional query apiId | 200 metadata array |
| GET | /credentials/:id | none | 200 metadata |
| PATCH | /credentials/:id/secret | exact secret object, not a wrapper | 200 metadata |
| DELETE | /credentials/:id | none | 200 message |

Synthetic create body (replace API ID with a registered test API):

```json
{"name":"Test credential","apiId":"api_1","secret":{"kind":"bearerToken","token":"synthetic-token-for-testing"}}
```

The other supported secret shapes are `{ "kind": "apiKey", "headerName": "x-api-key", "value": "synthetic-key" }` and `{ "kind": "basicAuth", "username": "test-user", "password": "synthetic-password" }`. Replacement preserves ID, API, workspace, origin and kind. It verifies the existing envelope using the current key, then writes a fresh nonce and uses the revision compare-and-set. A changed origin or concurrent replacement returns 409. Deletion and metadata reads do not require a key. A missing/invalid key or failed encryption/storage returns generic 503. Invalid inputs return 400, unauthenticated requests 401 via the existing JWT guard, nonowners 403, and missing or cross-workspace IDs 404. The service uses exact-shape validation instead of class-validator on secret bodies. Raw Prisma exceptions are not propagated.

The master key remains private server configuration; it is imported only for create/replace. No key defaults, no real secret in sample env, no automatic provisioning. The test-only HTTP origin flag uses the existing strict environment guard. Do not configure real credentials at this stage.

Limitations and next gates: actual Nest HTTP routing, malformed JSON/parser errors and request logging must be verified/sanitized in Phase 3.7; unit tests exercise the service with mocked Prisma, not the HTTP parser or production TLS. V1 uses the existing single-current-workspace convention. Existing API deletion permissions can indirectly delete credentials through cascade; review that authorization boundary before claiming OWNER-only lifecycle guarantees. Membership and API-origin changes are not transactionally locked across every service operation; worker must independently recheck current ownership and scope before injection. Phase 3.5 connects the worker to the stored credentials; end-to-end security and functional validation are pending. Future production deployment must secure transport, manage keys and enforce network egress protections.
