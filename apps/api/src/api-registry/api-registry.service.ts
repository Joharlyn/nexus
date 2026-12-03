import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';
import { CreateApiDto } from './dto/create-api.dto';
import { UpdateApiDto } from './dto/update-api.dto';

@Injectable()
export class ApiRegistryService {
  constructor(private readonly prisma: PrismaService) {}

  async create(userId: string, dto: CreateApiDto) {
    const membership = await this.getMembership(userId);

    return this.prisma.api.create({
      data: {
        name: dto.name.trim(),
        baseUrl: dto.baseUrl.trim(),
        description: dto.description?.trim() || null,

        workspaceId: membership.workspaceId,
        createdById: userId,
      },
      select: {
        id: true,
        name: true,
        baseUrl: true,
        description: true,
        createdAt: true,
        updatedAt: true,
      },
    });
  }

  async findAll(userId: string) {
    const membership = await this.getMembership(userId);

    return this.prisma.api.findMany({
      where: {
        workspaceId: membership.workspaceId,
      },
      select: {
        id: true,
        name: true,
        baseUrl: true,
        description: true,
        createdAt: true,
        updatedAt: true,
      },
      orderBy: {
        createdAt: 'desc',
      },
    });
  }

  async findOne(userId: string, apiId: string) {
    const membership = await this.getMembership(userId);

    const api = await this.prisma.api.findFirst({
      where: {
        id: apiId,
        workspaceId: membership.workspaceId,
      },
      select: {
        id: true,
        name: true,
        baseUrl: true,
        description: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    if (!api) {
      throw new NotFoundException('API not found.');
    }

    return api;
  }

  async update(
    userId: string,
    apiId: string,
    dto: UpdateApiDto,
  ) {
    const membership = await this.getMembership(userId);
    if (dto.baseUrl !== undefined && membership.role !== 'OWNER') {
      throw new ForbiddenException('Workspace owner access is required to change the API destination.');
    }

    const existingApi = await this.prisma.api.findFirst({
      where: {
        id: apiId,
        workspaceId: membership.workspaceId,
      },
      select: {
        id: true,
      },
    });

    if (!existingApi) {
      throw new NotFoundException('API not found.');
    }

    return this.prisma.api.update({
      where: {
        id: apiId,
        workspaceId: membership.workspaceId,
      },
      data: {
        ...(dto.name !== undefined && {
          name: dto.name.trim(),
        }),

        ...(dto.baseUrl !== undefined && {
          baseUrl: dto.baseUrl.trim(),
        }),

        ...(dto.description !== undefined && {
          description: dto.description.trim() || null,
        }),
      },
      select: {
        id: true,
        name: true,
        baseUrl: true,
        description: true,
        createdAt: true,
        updatedAt: true,
      },
    });
  }

  async remove(userId: string, apiId: string) {
    const membership = await this.getMembership(userId);
    // API deletion cascades to credentials. A MEMBER cannot indirectly revoke them.
    if (membership.role !== 'OWNER') {
      throw new ForbiddenException('Workspace owner access is required to delete an API.');
    }

    const existingApi = await this.prisma.api.findFirst({
      where: {
        id: apiId,
        workspaceId: membership.workspaceId,
      },
      select: {
        id: true,
      },
    });

    if (!existingApi) {
      throw new NotFoundException('API not found.');
    }

    await this.prisma.api.delete({
      where: {
        id: apiId,
        workspaceId: membership.workspaceId,
      },
    });

    return {
      message: 'API deleted successfully.',
    };
  }

  private async getMembership(userId: string) {
    const membership = await this.prisma.workspaceMember.findFirst({
      where: {
        userId,
      },
      select: {
        workspaceId: true,
        role: true,
      },
    });

    if (!membership) {
      throw new ForbiddenException(
        'The authenticated user does not belong to a workspace.',
      );
    }

    return membership;
  }
}