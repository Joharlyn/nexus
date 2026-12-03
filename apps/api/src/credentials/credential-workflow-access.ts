import { BadRequestException, ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import { CredentialRepository } from '@nexus/database';
import { normalizeHttpRequestConfig, credentialDestinationOrigin, assertCredentialScope } from '@nexus/execution-engine';
import { allowCredentialLocalTestHttp } from '@nexus/execution-engine/credential-encryption';
import type { PrismaService } from '../prisma/prisma.service';

type Node = { type: string; data: unknown };
/** Only metadata is read during save/validate/queue. Decrypt exclusively in the worker. */
export async function assertWorkflowCredentialAccess(prisma: PrismaService,
  membership: { workspaceId: string; role: string }, nodes: readonly Node[]): Promise<void> {
  for (const node of nodes) {
    if (node.type !== 'httpRequest') continue;
    if (!node.data || typeof node.data !== 'object') continue;
    const data = node.data as Record<string, unknown>;
    const raw = data.requestConfig;
    if (!raw || typeof raw !== 'object' || !Object.prototype.hasOwnProperty.call(raw, 'credentialReference')) continue;
    if (membership.role !== 'OWNER') throw new ForbiddenException('Workspace owner access is required for authenticated workflows.');
    let reference, origin: string, local: boolean;
    const apiId = data.apiId;
    try {
      reference = normalizeHttpRequestConfig(raw).credentialReference;
      if (!reference || typeof apiId !== 'string' || !apiId) throw new Error();
      local = allowCredentialLocalTestHttp(process.env.NODE_ENV, process.env.NEXUS_ALLOW_CREDENTIAL_LOCAL_TEST_HTTP);
      origin = credentialDestinationOrigin(data.baseUrl, local);
    } catch { throw new BadRequestException('Invalid workflow credential reference or destination.'); }
    let api, row;
    try {
      api = await prisma.api.findFirst({ where: { id: apiId, workspaceId: membership.workspaceId }, select: { id: true, baseUrl: true } });
      row = await new CredentialRepository(prisma).findMetadata(membership.workspaceId, reference.credentialId);
    } catch { throw new ServiceUnavailableException('Credential authorization is unavailable.'); }
    try {
      if (!api || api.id !== apiId || !row || credentialDestinationOrigin(api.baseUrl, local) !== origin || row.id !== reference.credentialId) throw new Error();
      assertCredentialScope({ workspaceId: row.workspaceId, apiId: row.apiId, origin: row.origin }, membership.workspaceId, apiId, origin, local);
    } catch { throw new BadRequestException('Credential is unavailable for this API destination.'); }
  }
}
