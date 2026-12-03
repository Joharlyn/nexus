import {
  BadRequestException, ConflictException, ForbiddenException, Injectable,
  NotFoundException, ServiceUnavailableException,
} from '@nestjs/common';
import { CredentialRepository } from '@nexus/database';
import {
  CredentialConfigError, credentialDestinationOrigin, normalizeCredentialCreateInput,
  normalizeCredentialReference, normalizeCredentialSecret,
} from '@nexus/execution-engine';
import { allowCredentialLocalTestHttp, importCredentialMasterKey } from '@nexus/execution-engine/credential-encryption';
import { openStoredCredential, prepareCredentialInsert, prepareCredentialReplacement, projectCredentialMetadata } from '@nexus/execution-engine/credential-persistence';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class CredentialsService {
  private readonly repository: CredentialRepository;

  constructor(private readonly prisma: PrismaService) {
    this.repository = new CredentialRepository(prisma);
  }

  // Do not pass raw Prisma errors (which can contain query arguments) to Nest logging.
  private async storage<T>(operation: () => Promise<T>): Promise<T> {
    try { return await operation(); }
    catch { throw new ServiceUnavailableException('Credential storage is unavailable.'); }
  }

  private validate<T>(operation: () => T): T {
    try { return operation(); }
    catch (error) {
      if (error instanceof CredentialConfigError) throw new BadRequestException(error.message);
      throw new BadRequestException('Invalid credential configuration.');
    }
  }

  private identifier(value: unknown): string {
    return this.validate(() => normalizeCredentialReference({ credentialId: value }).credentialId);
  }

  private async ownerWorkspace(userId: string): Promise<string> {
    if (typeof userId !== 'string' || !userId) throw new ForbiddenException('Workspace owner access is required.');
    // Match the existing application's current workspace selection convention.
    const membership = await this.storage(() => this.prisma.workspaceMember.findFirst({
      where: { userId }, select: { workspaceId: true, role: true },
    }));
    if (!membership || membership.role !== 'OWNER') throw new ForbiddenException('Workspace owner access is required.');
    return membership.workspaceId;
  }

  private async api(workspaceId: string, apiId: string) {
    const api = await this.storage(() => this.prisma.api.findFirst({
      where: { id: apiId, workspaceId }, select: { id: true, workspaceId: true, baseUrl: true },
    }));
    if (!api) throw new NotFoundException('API not found.');
    return api;
  }

  private async metadata(workspaceId: string, id: string) {
    const row = await this.storage(() => this.repository.findMetadata(workspaceId, id));
    if (!row) throw new NotFoundException('Credential not found.');
    return row;
  }

  private localTestHttp(): boolean {
    try { return allowCredentialLocalTestHttp(process.env.NODE_ENV, process.env.NEXUS_ALLOW_CREDENTIAL_LOCAL_TEST_HTTP); }
    catch { throw new ServiceUnavailableException('Credential security configuration is unavailable.'); }
  }

  private async key(): Promise<CryptoKey> {
    try { return await importCredentialMasterKey(process.env.NEXUS_CREDENTIAL_MASTER_KEY); }
    catch { throw new ServiceUnavailableException('Credential encryption is unavailable.'); }
  }

  async create(userId: string, input: unknown) {
    const workspaceId = await this.ownerWorkspace(userId);
    const normalized = this.validate(() => normalizeCredentialCreateInput(input));
    const api = await this.api(workspaceId, normalized.apiId);
    const local = this.localTestHttp();
    this.validate(() => credentialDestinationOrigin(api.baseUrl, local));
    const key = await this.key();
    let record: Awaited<ReturnType<typeof prepareCredentialInsert>>;
    try { record = await prepareCredentialInsert(key, workspaceId, api, normalized, local); }
    catch { throw new ServiceUnavailableException('Credential encryption is unavailable.'); }
    return projectCredentialMetadata(await this.storage(() => this.repository.create(record)));
  }

  async findAll(userId: string, apiId?: unknown) {
    const workspaceId = await this.ownerWorkspace(userId);
    const scopedApiId = apiId === undefined ? undefined : this.identifier(apiId);
    if (scopedApiId !== undefined) await this.api(workspaceId, scopedApiId);
    const rows = await this.storage(() => this.repository.list(workspaceId, scopedApiId));
    return rows.map(projectCredentialMetadata);
  }

  async findOne(userId: string, credentialId: unknown) {
    const workspaceId = await this.ownerWorkspace(userId);
    return projectCredentialMetadata(await this.metadata(workspaceId, this.identifier(credentialId)));
  }

  async replaceSecret(userId: string, credentialId: unknown, input: unknown) {
    const workspaceId = await this.ownerWorkspace(userId);
    const id = this.identifier(credentialId);
    const secret = this.validate(() => normalizeCredentialSecret(input));
    const metadata = await this.metadata(workspaceId, id);
    if (secret.kind !== metadata.kind) throw new BadRequestException('Credential kind cannot be changed.');
    const api = await this.api(workspaceId, metadata.apiId);
    const local = this.localTestHttp();
    const origin = this.validate(() => credentialDestinationOrigin(api.baseUrl, local));
    if (origin !== metadata.origin) throw new ConflictException('Credential destination changed. Create a new credential.');
    const scope = { id, workspaceId, apiId: api.id, origin };
    const row = await this.storage(() => this.repository.findForUse(scope));
    if (!row) throw new NotFoundException('Credential not found.');
    const key = await this.key();
    const lookup = { credentialId: id, workspaceId, apiId: api.id, destination: api.baseUrl };
    let envelope: Awaited<ReturnType<typeof prepareCredentialReplacement>>;
    try {
      // Refuse accidental replacement with the wrong master key or corrupt stored data.
      await openStoredCredential(key, row, lookup, local);
      envelope = await prepareCredentialReplacement(key, row, lookup, secret, local);
    } catch { throw new ServiceUnavailableException('Credential encryption is unavailable.'); }
    const replaced = await this.storage(() => this.repository.replaceSecret(scope, row.kind, row.revision, envelope));
    if (!replaced) throw new ConflictException('Credential changed. Refresh and try again.');
    return projectCredentialMetadata(await this.metadata(workspaceId, id));
  }

  async remove(userId: string, credentialId: unknown) {
    const workspaceId = await this.ownerWorkspace(userId);
    const id = this.identifier(credentialId);
    if (!await this.storage(() => this.repository.delete(workspaceId, id))) throw new NotFoundException('Credential not found.');
    return { message: 'Credential deleted successfully.' };
  }
}
