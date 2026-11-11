import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';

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
        },
        select: {
          id: true,
          name: true,
          method: true,
          path: true,
          description: true,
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
    await this.findOne(userId, apiId, endpointId);

    try {
      return await this.prisma.apiEndpoint.update({
        where: {
          id: endpointId,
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
        },
        select: {
          id: true,
          name: true,
          method: true,
          path: true,
          description: true,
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