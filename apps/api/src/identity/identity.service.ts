import {
  BadRequestException,
  ConflictException,
  ServiceUnavailableException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { compare, hash } from 'bcryptjs';
import { randomUUID } from 'node:crypto';

import { WorkspaceRole } from '@nexus/database';
import { PrismaService } from '../prisma/prisma.service';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { isSupportedPassword } from './password-policy';

@Injectable()
export class IdentityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
  ) {}

  async register(dto: RegisterDto) {
    if (!isSupportedPassword(dto.password)) {
      throw new BadRequestException('Password must contain at least 8 characters and at most 72 UTF-8 bytes.');
    }
    const email = dto.email.trim().toLowerCase();

    const existingUser = await this.prisma.user.findUnique({
      where: {
        email,
      },
    });

    if (existingUser) {
      throw new ConflictException(
        'A user with this email already exists.',
      );
    }

    const passwordHash = await hash(dto.password, 12);

    const workspaceSlug = this.createWorkspaceSlug(dto.workspaceName);

    try {
      return await this.prisma.$transaction(async (tx) => {
        // The unique constraint, not the preflight read, is the final arbiter.
        const user = await tx.user.create({
          data: {
            name: dto.name.trim(),
            email,
            passwordHash,
          },
        }).catch((error: unknown) => {
          if (error instanceof Error && 'code' in error && error.code === 'P2002') {
            throw new ConflictException('Registration conflicts with an existing user.');
          }
          throw error;
        });

        const workspace = await tx.workspace.create({
          data: {
            name: dto.workspaceName.trim(),
            slug: workspaceSlug,
          },
        });

        await tx.workspaceMember.create({
          data: {
            userId: user.id,
            workspaceId: workspace.id,
            role: WorkspaceRole.OWNER,
          },
        });

        return {
          user: {
            id: user.id,
            name: user.name,
            email: user.email,
            createdAt: user.createdAt,
          },
          workspace: {
            id: workspace.id,
            name: workspace.name,
            slug: workspace.slug,
          },
          role: WorkspaceRole.OWNER,
        };
      });
    } catch (error) {
      if (error instanceof ConflictException) throw error;
      // Do not expose raw database errors or query arguments.
      throw new ServiceUnavailableException('Registration is temporarily unavailable.');
    }
  }

  async login(dto: LoginDto) {
    if (!isSupportedPassword(dto.password)) {
      throw new UnauthorizedException('Invalid email or password.');
    }
    const email = dto.email.trim().toLowerCase();

    const user = await this.prisma.user.findUnique({
      where: {
        email,
      },
      include: {
        memberships: {
          include: {
            workspace: true,
          },
          take: 1,
        },
      },
    });

    if (!user) {
      throw new UnauthorizedException('Invalid email or password.');
    }

    const passwordMatches = await compare(
      dto.password,
      user.passwordHash,
    );

    if (!passwordMatches) {
      throw new UnauthorizedException('Invalid email or password.');
    }

    const accessToken = await this.jwtService.signAsync({
      sub: user.id,
      email: user.email,
    });

    const membership = user.memberships[0];

    return {
      accessToken,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
      },
      workspace: membership
        ? {
            id: membership.workspace.id,
            name: membership.workspace.name,
            slug: membership.workspace.slug,
            role: membership.role,
          }
        : null,
    };
  }

  async getProfile(userId: string) {
  const user = await this.prisma.user.findUnique({
    where: {
      id: userId,
    },
    select: {
      id: true,
      name: true,
      email: true,
      createdAt: true,
      memberships: {
        take: 1,
        select: {
          role: true,
          workspace: {
            select: {
              id: true,
              name: true,
              slug: true,
            },
          },
        },
      },
    },
  });

  if (!user) {
    throw new UnauthorizedException('User no longer exists.');
  }

  const membership = user.memberships[0];

  return {
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      createdAt: user.createdAt,
    },
    workspace: membership
      ? {
          ...membership.workspace,
          role: membership.role,
        }
      : null,
  };
}

  private createWorkspaceSlug(name: string) {
    const baseSlug = name
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');

    const suffix = randomUUID().slice(0, 8);

    return `${baseSlug || 'workspace'}-${suffix}`;
  }
}
