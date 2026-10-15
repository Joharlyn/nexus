import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';
import { CreateApiDto } from './dto/create-api.dto';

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