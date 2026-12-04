import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@nexus/database';
import { normalizeEndpointRequestConfig } from '@nexus/execution-engine';

import { PrismaService } from '../prisma/prisma.service';
import { CreateApiEndpointDto } from './dto/create-api-endpoint.dto';
import { UpdateApiEndpointDto } from './dto/update-api-endpoint.dto';

@Injectable()
export class ApiEndpointsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(
    userId: string,
    apiId: string,
    dto: CreateApiEndpointDto,
  ) {
    const api = await this.getAccessibleApi(userId, apiId);

    try {
      return await this.prisma.apiEndpoint.create({
        data: {
          name: dto.name.trim(),
          method: dto.method,
          path: dto.path.trim(),
          description: dto.description?.trim() || null,
          apiId: api.id,
          ...(dto.requestConfig !== undefined && {
            requestConfig: this.toStoredConfig(dto.method, dto.path.trim(), dto.requestConfig),
          }),
        },
        select: {
          id: true,
          name: true,
          method: true,
          path: true,
          description: true,
          requestConfig: true,
          apiId: true,
          createdAt: true,
          updatedAt: true,
        },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          'An endpoint with this method and path already exists for this API.',
        );
      }

      throw error;
    }
  }

  async findAll(userId: string, apiId: string) {
    const api = await this.getAccessibleApi(userId, apiId);

    return this.prisma.apiEndpoint.findMany({
      where: {
        apiId: api.id,
      },
      select: {
        id: true,
        name: true,
        method: true,
        path: true,
        description: true,
        requestConfig: true,
        apiId: true,
        createdAt: true,
        updatedAt: true,
      },
      orderBy: [
        {
          createdAt: 'asc',
        },
      ],
    });
  }

  async findOne(
    userId: string,
    apiId: string,
    endpointId: string,
  ) {
    const api = await this.getAccessibleApi(userId, apiId);

    const endpoint = await this.prisma.apiEndpoint.findFirst({
      where: {
        id: endpointId,
        apiId: api.id,
      },
      select: {
        id: true,
        name: true,
        method: true,
        path: true,
        description: true,
        requestConfig: true,
        apiId: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    if (!endpoint) {
      throw new NotFoundException('API endpoint not found.');
    }

    return endpoint;
  }

  async update(
    userId: string,
    apiId: string,
    endpointId: string,
    dto: UpdateApiEndpointDto,
  ) {
    const existing = await this.findOne(userId, apiId, endpointId);
    const affectsConfig = dto.method !== undefined || dto.path !== undefined || dto.requestConfig !== undefined;
    const nextMethod = dto.method ?? existing.method;
    const nextPath = dto.path === undefined ? existing.path : dto.path.trim();
    const nextConfig = dto.requestConfig === undefined ? existing.requestConfig : dto.requestConfig;
    // Validate the effective configuration, not only the supplied fields. Compare the
    // observed method/path/config atomically so a concurrent edit cannot invalidate it.
    const storedConfig = affectsConfig ? this.toStoredConfig(nextMethod, nextPath, nextConfig) : undefined;

    try {
      return await this.prisma.apiEndpoint.update({
        where: {
          id: endpointId,
          apiId: existing.apiId,
          ...(affectsConfig && {
            method: existing.method,
            path: existing.path,
            requestConfig: { equals: existing.requestConfig === null ? Prisma.DbNull : existing.requestConfig as Prisma.InputJsonValue },
          }),
        },
        data: {
          ...(dto.name !== undefined && {
            name: dto.name.trim(),
          }),

          ...(dto.method !== undefined && {
            method: dto.method,
          }),

          ...(dto.path !== undefined && {
            path: dto.path.trim(),
          }),

          ...(dto.description !== undefined && {
            description: dto.description.trim() || null,
          }),
          ...(dto.requestConfig !== undefined && { requestConfig: storedConfig }),
        },
        select: {
          id: true,
          name: true,
          method: true,
          path: true,
          description: true,
          requestConfig: true,
          apiId: true,
          createdAt: true,
          updatedAt: true,
        },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          'An endpoint with this method and path already exists for this API.',
        );
      }

      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw new ConflictException('The endpoint changed or was removed. Reload it before saving.');
      }
      throw error;
    }
  }

  async remove(
    userId: string,
    apiId: string,
    endpointId: string,
  ) {
    await this.findOne(userId, apiId, endpointId);

    await this.prisma.apiEndpoint.delete({
      where: {
        id: endpointId,
      },
    });

    return {
      message: 'API endpoint deleted successfully.',
    };
  }

  private toStoredConfig(method: string, path: string, value: unknown): Prisma.InputJsonObject | typeof Prisma.DbNull {
    if (value === null) return Prisma.DbNull;
    try {
      return normalizeEndpointRequestConfig(method, path, value) as Prisma.InputJsonObject;
    } catch {
      throw new BadRequestException('Invalid standalone endpoint request configuration.');
    }
  }

  private async getAccessibleApi(
    userId: string,
    apiId: string,
  ) {
    const membership = await this.prisma.workspaceMember.findFirst({
      where: {
        userId,
      },
      select: {
        workspaceId: true,
      },
    });

    if (!membership) {
      throw new NotFoundException('Workspace not found.');
    }

    const api = await this.prisma.api.findFirst({
      where: {
        id: apiId,
        workspaceId: membership.workspaceId,
      },
      select: {
        id: true,
      },
    });

    if (!api) {
      throw new NotFoundException('API not found.');
    }

    return api;
  }
}
