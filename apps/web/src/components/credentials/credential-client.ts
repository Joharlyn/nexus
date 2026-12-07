import {
  credentialDestinationOrigin, normalizeCredentialReference,
  normalizeCredentialCreateInput, normalizeCredentialSecret,
  type CredentialMetadata, type CredentialKind, type CredentialSecret,
  type HttpRequestConfig,
} from '@nexus/execution-engine';

export const credentialKindLabels: Record<CredentialKind, string> = {
  apiKey: 'API Key', bearerToken: 'Bearer Token', basicAuth: 'Basic Authentication',
};
const invalid = () => new Error('Invalid credential metadata received.');
const identifier = (v: unknown) => normalizeCredentialReference({ credentialId: v }).credentialId;
export function readCredentialMetadata(value: unknown): CredentialMetadata {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid();
  const r = value as Record<string, unknown>;
  if (typeof r.name !== 'string' || !r.name.trim() || r.name.length > 100 ||
      (r.kind !== 'apiKey' && r.kind !== 'bearerToken' && r.kind !== 'basicAuth') ||
      typeof r.origin !== 'string' || typeof r.createdAt !== 'string' || typeof r.updatedAt !== 'string' ||
      !Number.isFinite(Date.parse(r.createdAt)) || !Number.isFinite(Date.parse(r.updatedAt))) throw invalid();
  // The local test origin may be displayed; only the server can authorize it.
  if (credentialDestinationOrigin(r.origin, true) !== r.origin) throw invalid();
  return { id: identifier(r.id), apiId: identifier(r.apiId), workspaceId: identifier(r.workspaceId),
    name: r.name, kind: r.kind, origin: r.origin, createdAt: r.createdAt, updatedAt: r.updatedAt };
}
export function readCredentialList(value: unknown): CredentialMetadata[] {
  if (!Array.isArray(value)) throw invalid();
  const rows = value.map(readCredentialMetadata);
  if (new Set(rows.map(row => row.id)).size !== rows.length) throw invalid();
  return rows;
}
export function matchingCredentials(rows: readonly CredentialMetadata[], apiId: string, baseUrl: string): CredentialMetadata[] {
  try {
    const origin = credentialDestinationOrigin(baseUrl, true);
    return rows.filter(row => row.apiId === apiId && row.origin === origin);
  } catch { return []; }
}
export function credentialSelectionError(id: string, rows: readonly CredentialMetadata[], loading: boolean, loadError: string): string {
  if (!id) return '';
  if (loading) return 'Checking credential availability…';
  if (loadError) return 'Credential availability could not be verified. Reload or explicitly remove the reference.';
  return rows.some(row => row.id === id) ? '' : 'Saved credential is unavailable for this API origin. Select another or explicitly remove it.';
}
export function withCredentialSelection(config: HttpRequestConfig, id: string): HttpRequestConfig {
  const next = { ...config };
  if (id) next.credentialReference = normalizeCredentialReference({ credentialId: id });
  else delete next.credentialReference;
  return next;
}
export function credentialRequestError(status: number): string {
  switch (status) {
    case 401: return 'Session expired. Sign in again.';
    case 403: return 'Workspace owner access is required.';
    case 404: return 'API or credential is no longer available. Refresh the list.';
    case 409: return 'Credential or API changed. Refresh before continuing.';
    case 400: return 'Invalid credential configuration or unsupported destination. Check the entered values.';
    case 503: return 'Credential storage or encryption is unavailable.';
    default: return 'Credential request failed. Try again.';
  }
}
export function secretFromFields(kind: CredentialKind, fields: { get(name: string): unknown }): CredentialSecret {
  switch (kind) {
    case 'apiKey': return normalizeCredentialSecret({ kind, headerName: fields.get('headerName'), value: fields.get('value') });
    case 'bearerToken': return normalizeCredentialSecret({ kind, token: fields.get('token') });
    case 'basicAuth': return normalizeCredentialSecret({ kind, username: fields.get('username'), password: fields.get('password') });
  }
}
export function createInputFromFields(kind: CredentialKind, fields: { get(name: string): unknown }) {
  return normalizeCredentialCreateInput({ name: fields.get('name'), apiId: fields.get('apiId'), secret: secretFromFields(kind, fields) });
}
