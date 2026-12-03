/** Phase 3.1: shared contracts only. No credential is injected into a request here. */
export const CREDENTIAL_API_KEY_HEADERS = ['x-api-key', 'api-key', 'x-auth-token', 'x-access-token'] as const;
export type CredentialApiKeyHeader = typeof CREDENTIAL_API_KEY_HEADERS[number];
export type CredentialKind = 'apiKey' | 'bearerToken' | 'basicAuth';
export type CredentialSecret =
  | { kind: 'apiKey'; headerName: CredentialApiKeyHeader; value: string }
  | { kind: 'bearerToken'; token: string }
  | { kind: 'basicAuth'; username: string; password: string };
/** References are the only credential data permitted in a workflow or execution snapshot. */
export type CredentialReference = { credentialId: string };
export type CredentialScope = { workspaceId: string; apiId: string; origin: string };
export type CredentialMetadata = CredentialScope & {
  id: string; name: string; kind: CredentialKind; createdAt: string; updatedAt: string;
};
export type CredentialCreateInput = { name: string; apiId: string; secret: CredentialSecret };
export class CredentialConfigError extends Error {
  constructor(message: string) { super(message); this.name = 'CredentialConfigError'; }
}
const fail = (message: string): never => { throw new CredentialConfigError(message); };
function plain(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value) ||
      (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)) {
    return fail('Credential configuration must be a plain object.');
  }
  for (const key of Reflect.ownKeys(value)) {
    const d = Object.getOwnPropertyDescriptor(value, key);
    if (typeof key !== 'string' || !d || !('value' in d) || !d.enumerable) {
      fail('Credential configuration must contain only enumerable data fields.');
    }
  }
  return value as Record<string, unknown>;
}
function exact(record: Record<string, unknown>, fields: readonly string[]): void {
  const keys = Object.keys(record);
  if (keys.length !== fields.length || keys.some(key => !fields.includes(key))) {
    fail('Credential configuration contains missing or unsupported fields.');
  }
}
function id(value: unknown): string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(value)) return fail('Credential identifier is invalid.');
  return value;
}
function name(value: unknown): string {
  if (typeof value !== 'string' || /[\x00-\x1F\x7F]/.test(value) || value.trim().length < 1 || value.trim().length > 100) {
    return fail('Credential name must contain 1 to 100 characters without control characters.');
  }
  return value.trim();
}
function headerSecret(value: unknown): string {
  // Visible ASCII only, no whitespace at the edges. Do not trim actual secrets.
  if (typeof value !== 'string' || value.length < 1 || value.length > 4096 ||
      /[^\x20-\x7E]/.test(value) || value.trim() !== value) {
    return fail('Credential header value is invalid.');
  }
  return value;
}
function basicPart(value: unknown, username: boolean): string {
  // ASCII is an intentional V1 interoperability restriction for Basic auth.
  if (typeof value !== 'string' || value.length < 1 || value.length > 1024 ||
      /[^\x20-\x7E]/.test(value) || (username && (value.includes(':') || value.trim() === ''))) {
    return fail(username ? 'Basic authentication username is invalid.' : 'Basic authentication password is invalid.');
  }
  return value;
}
/** For server-side use only. Errors never interpolate input values or unknown field names. */
export function normalizeCredentialSecret(value: unknown): CredentialSecret {
  const record = plain(value);
  switch (record.kind) {
    case 'apiKey': {
      exact(record, ['kind', 'headerName', 'value']);
      const header = record.headerName;
      if (typeof header !== 'string' || !(CREDENTIAL_API_KEY_HEADERS as readonly string[]).includes(header.toLowerCase())) {
        return fail('API key header is not supported.');
      }
      return { kind: 'apiKey', headerName: header.toLowerCase() as CredentialApiKeyHeader, value: headerSecret(record.value) };
    }
    case 'bearerToken': {
      exact(record, ['kind', 'token']);
      const token = headerSecret(record.token);
      if (!/^[A-Za-z0-9._~+/-]+=*$/.test(token)) return fail('Bearer token format is invalid.');
      return { kind: 'bearerToken', token };
    }
    case 'basicAuth':
      exact(record, ['kind', 'username', 'password']);
      return { kind: 'basicAuth', username: basicPart(record.username, true), password: basicPart(record.password, false) };
    default: return fail('Credential kind is not supported.');
  }
}
export function normalizeCredentialCreateInput(value: unknown): CredentialCreateInput {
  const record = plain(value);
  exact(record, ['name', 'apiId', 'secret']);
  return { name: name(record.name), apiId: id(record.apiId), secret: normalizeCredentialSecret(record.secret) };
}
export function normalizeCredentialReference(value: unknown): CredentialReference {
  const record = plain(value);
  exact(record, ['credentialId']);
  return { credentialId: id(record.credentialId) };
}
/** HTTPS required by default. Explicit opt-in for the exact local test server, not private networks generally. */
export function credentialDestinationOrigin(value: unknown, allowLocalTestHttp = false): string {
  if (typeof value !== 'string' || value.length > 8192 || !/^https?:\/\//i.test(value) ||
      /[\x00-\x20\x7F\\#]/.test(value)) return fail('Credential destination URL is invalid.');
  let url: URL;
  try { url = new URL(value); } catch { return fail('Credential destination URL is invalid.'); }
  // Also reject empty userinfo such as https://@example.test.
  const authority = value.slice(value.indexOf('://') + 3).split(/[/?]/, 1)[0];
  if (!authority || authority.includes('@') || url.username || url.password || !url.hostname) {
    return fail('Credential destination URL is invalid.');
  }
  if (url.protocol !== 'https:' && !(allowLocalTestHttp === true &&
      url.protocol === 'http:' && url.origin === 'http://127.0.0.1:4100' && authority === '127.0.0.1:4100')) {
    return fail('Authenticated requests require HTTPS.');
  }
  return url.origin;
}
/** Server-owned scope; not an SSRF defense. Caller must supply trusted workspace and API IDs. */
export function normalizeCredentialScope(value: unknown, allowLocalTestHttp = false): CredentialScope {
  const record = plain(value);
  exact(record, ['workspaceId', 'apiId', 'origin']);
  const origin = credentialDestinationOrigin(record.origin, allowLocalTestHttp);
  if (record.origin !== origin) return fail('Credential scope must contain a canonical origin.');
  return { workspaceId: id(record.workspaceId), apiId: id(record.apiId), origin };
}
export function assertCredentialScope(scope: unknown, workspaceId: string, apiId: string,
  destination: string, allowLocalTestHttp = false): void {
  const stored = normalizeCredentialScope(scope, allowLocalTestHttp);
  if (stored.workspaceId !== id(workspaceId) || stored.apiId !== id(apiId) ||
      stored.origin !== credentialDestinationOrigin(destination, allowLocalTestHttp)) {
    fail('Credential is not available for this API destination.');
  }
}
