import { BadRequestException, ForbiddenException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { credentialDestinationOrigin, type CredentialSecret } from '@nexus/execution-engine';
import { allowCredentialLocalTestHttp, importCredentialMasterKey } from '@nexus/execution-engine/credential-encryption';
import { openStoredCredential } from '@nexus/execution-engine/credential-persistence';
import type { PrismaService } from '../prisma/prisma.service';

export type EndpointCredentialScope = {
  userId: string; workspaceId: string; apiId: string; endpointId: string; credentialId: string;
  baseUrl: string; destination: string; method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; path: string;
};

/** Recheck current OWNER membership, exact credential binding and registered routing metadata
 * in one scoped read. No fallback to another credential or API. No raw storage errors escape.
 * Authorization is a snapshot; an in-flight request cannot be retroactively revoked.
 */
export async function resolveEndpointTestCredential(prisma: PrismaService, scope: EndpointCredentialScope,
  env: NodeJS.ProcessEnv = process.env): Promise<CredentialSecret> {
  let local: boolean;
  try { local = allowCredentialLocalTestHttp(env.NODE_ENV, env.NEXUS_ALLOW_CREDENTIAL_LOCAL_TEST_HTTP); }
  catch { throw new ServiceUnavailableException('Credential security configuration is unavailable.'); }
  let origin: string;
  try {
    origin = credentialDestinationOrigin(scope.destination, local);
    if (origin !== credentialDestinationOrigin(scope.baseUrl, local)) throw new Error();
  } catch { throw new BadRequestException('Credential destination is not permitted.'); }
  let row: Awaited<ReturnType<typeof findCredential>>;
  try { row = await findCredential(prisma, scope, origin); }
  catch { throw new ServiceUnavailableException('Credential storage is unavailable.'); }
  if (!row) throw new NotFoundException('Credential is not available for this endpoint.');
  // Repeat the binding check even though the database query already scopes the row.
  if (row.id !== scope.credentialId || row.workspaceId !== scope.workspaceId || row.apiId !== scope.apiId || row.origin !== origin) {
    throw new ForbiddenException('Credential is not available for this endpoint.');
  }
  try {
    const key = await importCredentialMasterKey(env.NEXUS_CREDENTIAL_MASTER_KEY);
    return await openStoredCredential(key, row, {credentialId:scope.credentialId, workspaceId:scope.workspaceId,
      apiId:scope.apiId, destination:scope.destination}, local);
  } catch { throw new ServiceUnavailableException('Credential encryption is unavailable.'); }
}

function findCredential(prisma: PrismaService, scope: EndpointCredentialScope, origin: string) {
  return prisma.credential.findFirst({
    where: {id:scope.credentialId, workspaceId:scope.workspaceId, apiId:scope.apiId, origin,
      api: {id:scope.apiId, workspaceId:scope.workspaceId, baseUrl:scope.baseUrl,
        workspace: {memberships:{some:{userId:scope.userId,role:'OWNER'}}},
        endpoints:{some:{id:scope.endpointId,method:scope.method,path:scope.path}}}},
    select: {id:true,name:true,kind:true,workspaceId:true,apiId:true,origin:true,encryptedSecret:true,createdAt:true,updatedAt:true},
  });
}
