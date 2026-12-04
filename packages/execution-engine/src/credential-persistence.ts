/** Server-side only. Scope must originate from authorized API metadata, never request JSON. */
import { assertCredentialScope, credentialDestinationOrigin, normalizeCredentialCreateInput,
  normalizeCredentialReference, normalizeCredentialScope, normalizeCredentialSecret,
  type CredentialKind, type CredentialMetadata, type CredentialScope, type CredentialSecret } from './credential-config';
import { encryptCredential, decryptCredential, type CredentialEnvelope, type CredentialEncryptionBinding } from './credential-encryption';

export type CredentialInsert = CredentialScope & {
  id: string; name: string; kind: CredentialKind; encryptedSecret: CredentialEnvelope;
};
export type CredentialStoredRecord = Omit<CredentialInsert, 'encryptedSecret'> & {
  encryptedSecret: unknown; createdAt: Date; updatedAt: Date;
};
export type CredentialMetadataRecord = Omit<CredentialStoredRecord, 'encryptedSecret'>;
export type CredentialLookup = { credentialId: string; workspaceId: string; apiId: string; destination: string };
export type TrustedCredentialApi = { id: string; workspaceId: string; baseUrl: string };
export class CredentialPersistenceError extends Error {
  constructor(message: string) { super(message); this.name = 'CredentialPersistenceError'; }
}
function binding(row: Pick<CredentialStoredRecord, 'id' | 'workspaceId' | 'apiId' | 'origin' | 'kind'>): CredentialEncryptionBinding {
  return { credentialId: row.id, workspaceId: row.workspaceId, apiId: row.apiId, origin: row.origin, kind: row.kind };
}
function checkedBinding(row: CredentialStoredRecord, lookup: CredentialLookup, allowLocalTestHttp: boolean): CredentialEncryptionBinding {
  if (normalizeCredentialReference({ credentialId: lookup.credentialId }).credentialId !== row.id) {
    throw new CredentialPersistenceError('Credential is not available for this API destination.');
  }
  assertCredentialScope({ workspaceId: row.workspaceId, apiId: row.apiId, origin: row.origin },
    lookup.workspaceId, lookup.apiId, lookup.destination, allowLocalTestHttp);
  return binding(row);
}
/** Generates an ID before encryption because it forms part of the authenticated binding. */
export async function prepareCredentialInsert(key: CryptoKey, workspaceId: string, api: TrustedCredentialApi,
  input: unknown, allowLocalTestHttp = false): Promise<CredentialInsert> {
  const normalized = normalizeCredentialCreateInput(input);
  if (api.workspaceId !== workspaceId || normalized.apiId !== api.id) {
    throw new CredentialPersistenceError('Credential is not available for this API destination.');
  }
  const scope = normalizeCredentialScope({ workspaceId, apiId: api.id,
    origin: credentialDestinationOrigin(api.baseUrl, allowLocalTestHttp) }, allowLocalTestHttp);
  const id = globalThis.crypto.randomUUID();
  const kind = normalized.secret.kind;
  const encryptedSecret = await encryptCredential(key, { ...scope, credentialId: id, kind }, normalized.secret, allowLocalTestHttp);
  return { id, name: normalized.name, kind, ...scope, encryptedSecret };
}
/** Explicit projection: never spread a database row into an HTTP response. */
export function projectCredentialMetadata(row: CredentialMetadataRecord): CredentialMetadata {
  return { id: row.id, name: row.name, kind: row.kind, workspaceId: row.workspaceId,
    apiId: row.apiId, origin: row.origin, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() };
}
/** Revalidate exact record ID and runtime destination before decrypting. No fallback to another credential. */
export async function openStoredCredential(key: CryptoKey, row: CredentialStoredRecord | null,
  lookup: CredentialLookup, allowLocalTestHttp = false): Promise<CredentialSecret> {
  if (!row) throw new CredentialPersistenceError('Credential is not available for this API destination.');
  const scope = checkedBinding(row, lookup, allowLocalTestHttp);
  return decryptCredential(key, scope, row.encryptedSecret, allowLocalTestHttp);
}
/** Replacement preserves ID, scope and kind; changes of kind or origin require a new credential. */
export async function prepareCredentialReplacement(key: CryptoKey, row: CredentialStoredRecord,
  lookup: CredentialLookup, newSecret: unknown, allowLocalTestHttp = false): Promise<CredentialEnvelope> {
  const scope = checkedBinding(row, lookup, allowLocalTestHttp);
  const secret = normalizeCredentialSecret(newSecret);
  if (secret.kind !== row.kind) throw new CredentialPersistenceError('Credential kind cannot be changed.');
  return encryptCredential(key, scope, secret, allowLocalTestHttp);
}

// Reuse the engine's known-value credential header and response filtering helpers
// through this existing server-side entry point; never expose secrets to the browser.
export { buildCredentialHeader, credentialSensitiveVariants, containsCredentialValue } from './credential-http';
