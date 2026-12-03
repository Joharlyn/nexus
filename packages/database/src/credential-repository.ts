/** Internal database adapter. Authorization and encryption are required at the caller boundary. */
import type { Prisma, PrismaClient } from './generated/prisma/client';

export const credentialMetadataSelect = {
  id: true, name: true, kind: true, workspaceId: true, apiId: true, origin: true,
  createdAt: true, updatedAt: true,
} as const satisfies Prisma.CredentialSelect;
const credentialSecretSelect = { ...credentialMetadataSelect, encryptedSecret: true, revision: true } as const satisfies Prisma.CredentialSelect;
export type StoredCredentialMetadata = Prisma.CredentialGetPayload<{ select: typeof credentialMetadataSelect }>;
export type StoredCredential = Prisma.CredentialGetPayload<{ select: typeof credentialSecretSelect }>;
type Envelope = { version: 1; algorithm: 'A256GCM'; nonce: string; ciphertext: string; tag: string };
type Insert = Omit<StoredCredentialMetadata, 'createdAt' | 'updatedAt'> & { encryptedSecret: Envelope };
type Scope = Pick<StoredCredentialMetadata, 'id' | 'workspaceId' | 'apiId' | 'origin'>;
function required(value: string): string {
  if (typeof value !== 'string' || value.length === 0) throw new Error('Credential scope is required.');
  return value;
}
function scopeWhere(scope: Scope) {
  // Construct the filter explicitly rather than forwarding a caller object to Prisma.
  return { id: required(scope.id), workspaceId: required(scope.workspaceId), apiId: required(scope.apiId), origin: required(scope.origin) };
}
function envelopeJson(e: Envelope): Prisma.InputJsonObject {
  return { version: e.version, algorithm: e.algorithm, nonce: e.nonce, ciphertext: e.ciphertext, tag: e.tag };
}
export class CredentialRepository {
  constructor(private readonly db: Pick<PrismaClient, 'credential'>) {}

  create(record: Insert): Promise<StoredCredentialMetadata> {
    return this.db.credential.create({ data: { id: record.id, name: record.name, kind: record.kind,
      workspaceId: record.workspaceId, apiId: record.apiId, origin: record.origin,
      encryptedSecret: envelopeJson(record.encryptedSecret) }, select: credentialMetadataSelect });
  }
  list(workspaceId: string, apiId?: string): Promise<StoredCredentialMetadata[]> {
    return this.db.credential.findMany({ where: { workspaceId: required(workspaceId), ...(apiId === undefined ? {} : { apiId: required(apiId) }) },
      select: credentialMetadataSelect, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }] });
  }
  findMetadata(workspaceId: string, id: string): Promise<StoredCredentialMetadata | null> {
    return this.db.credential.findFirst({ where: { workspaceId: required(workspaceId), id: required(id) }, select: credentialMetadataSelect });
  }
  /** Internal only, never serialize this result to an HTTP response. */
  findForUse(scope: Scope): Promise<StoredCredential | null> {
    return this.db.credential.findFirst({ where: scopeWhere(scope), select: credentialSecretSelect });
  }
  /** Same-kind replacement; compare revision to detect a concurrent change. */
  async replaceSecret(scope: Scope, kind: StoredCredentialMetadata['kind'], expectedRevision: number, encryptedSecret: Envelope): Promise<boolean> {
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1) throw new Error('Credential revision is invalid.');
    const result = await this.db.credential.updateMany({ where: { ...scopeWhere(scope), kind, revision: expectedRevision },
      data: { encryptedSecret: envelopeJson(encryptedSecret), revision: { increment: 1 } } });
    return result.count === 1;
  }
  async delete(workspaceId: string, id: string): Promise<boolean> {
    const result = await this.db.credential.deleteMany({ where: { workspaceId: required(workspaceId), id: required(id) } });
    return result.count === 1;
  }
}
