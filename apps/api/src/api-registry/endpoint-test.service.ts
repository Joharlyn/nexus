import { BadRequestException, ForbiddenException, HttpException, HttpStatus, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { normalizeCredentialReference, type HttpTransport } from '@nexus/execution-engine';
import { resolveEndpointTestCredential } from './endpoint-test-credential';
import { PrismaService } from '../prisma/prisma.service';
import { EndpointTestAdmission, executeEndpointTest, prepareEndpointTest, type PreparedEndpointTest } from './endpoint-test-runner';
import type { TestApiEndpointDto } from './dto/test-api-endpoint.dto';

export const ENDPOINT_TEST_TRANSPORT = Symbol('ENDPOINT_TEST_TRANSPORT');

@Injectable()
export class EndpointTestService {
  private readonly admission = new EndpointTestAdmission();

  constructor(private readonly prisma: PrismaService, @Inject(ENDPOINT_TEST_TRANSPORT) private readonly transport: HttpTransport) {}

  async test(userId: string, apiId: string, endpointId: string, dto: TestApiEndpointDto) {
    if (!dto || typeof dto !== 'object' || Array.isArray(dto) ||
        Object.keys(dto).some(key => key !== 'requestConfig' && key !== 'confirmMutation' && key !== 'credentialId') ||
        (dto.confirmMutation !== undefined && typeof dto.confirmMutation !== 'boolean') || dto.requestConfig === null) {
      throw new BadRequestException('Invalid endpoint test request.');
    }
    let credentialId: string | undefined;
    if (dto.credentialId !== undefined) {
      try { credentialId = normalizeCredentialReference({credentialId:dto.credentialId}).credentialId; }
      catch { throw new BadRequestException('Invalid endpoint test request.'); }
    }
    const release = this.admission.acquire(userId);
    if (!release) throw new HttpException('Endpoint testing capacity reached. Try again later.', HttpStatus.TOO_MANY_REQUESTS);
    let releaseWorkspace: (() => void) | undefined;
    try {
      // Match the same workspace-selection semantics as the endpoint CRUD.
      const membership = await this.prisma.workspaceMember.findFirst({ where: {userId}, select: {workspaceId: true, role: true} });
      if (!membership) throw new NotFoundException('Workspace not found.');
      if (credentialId !== undefined && membership.role !== 'OWNER') throw new ForbiddenException('Workspace owner access is required.');
      releaseWorkspace = this.admission.acquireWorkspace(membership.workspaceId);
      if (!releaseWorkspace) throw new HttpException('Endpoint testing capacity reached. Try again later.', HttpStatus.TOO_MANY_REQUESTS);
      // Recheck membership as part of the scoped endpoint lookup. All routing metadata is server-owned.
      const endpoint = await this.prisma.apiEndpoint.findFirst({
        where: {id: endpointId, apiId, api: {workspaceId: membership.workspaceId, workspace: {memberships: {some: {userId}}}}},
        select: {method: true, path: true, requestConfig: true, api: {select: {baseUrl: true}}},
      });
      if (!endpoint) throw new NotFoundException('API endpoint not found.');
      if (endpoint.method !== 'GET' && dto.confirmMutation !== true) {
        throw new BadRequestException('Confirm that this request may modify external data.');
      }
      let prepared: PreparedEndpointTest;
      try {
        prepared = prepareEndpointTest(endpoint.api.baseUrl, endpoint.method, endpoint.path,
          dto.requestConfig === undefined ? endpoint.requestConfig ?? undefined : dto.requestConfig);
      } catch {
        throw new BadRequestException('Invalid standalone endpoint request configuration.');
      }
      const credential = credentialId === undefined ? undefined : await resolveEndpointTestCredential(this.prisma, {
        userId, workspaceId: membership.workspaceId, apiId, endpointId, credentialId,
        baseUrl: endpoint.api.baseUrl, destination: prepared.url, method: endpoint.method, path: endpoint.path,
      });
      return await executeEndpointTest(prepared, this.transport, credential);
    } finally {
      releaseWorkspace?.();
      release();
    }
  }
}
