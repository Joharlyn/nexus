import { BadRequestException, ConflictException, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { WorkspaceRole } from '@nexus/database';
import { PrismaService } from '../prisma/prisma.service';

function displayName(value: unknown): string {
  if (typeof value !== 'string' || Array.from(value).some(character => { const code = character.charCodeAt(0); return code <= 0x1f || (code >= 0x7f && code <= 0x9f); }) || Array.from(value).length > 100) {
    throw new BadRequestException('Invalid display name.');
  }
  const name = value.trim();
  if (Array.from(name).length < 2) throw new BadRequestException('Invalid display name.');
  return name;
}

@Injectable()
export class SettingsService {
  constructor(private readonly prisma: PrismaService) {}

  async updateAccount(userId: string, value: unknown): Promise<void> {
    const name = displayName(value);
    const result = await this.prisma.user.updateMany({ where: { id: userId }, data: { name } });
    if (result.count !== 1) throw new UnauthorizedException('Authentication required.');
  }

  async updateWorkspace(userId: string, value: unknown): Promise<void> {
    const name = displayName(value);
    try {
      await this.prisma.$transaction(async tx => {
        const memberships = await tx.workspaceMember.findMany({ where: { userId }, take: 2,
          select: { workspaceId: true, role: true } });
        if (memberships.length !== 1 || memberships[0].role !== WorkspaceRole.OWNER) {
          throw new ForbiddenException('A single owner membership is required.');
        }
        const result = await tx.workspace.updateMany({ where: { id: memberships[0].workspaceId,
          memberships: { some: { userId, role: WorkspaceRole.OWNER } } }, data: { name } });
        if (result.count !== 1) throw new ForbiddenException('Workspace update denied.');
      }, { isolationLevel: 'Serializable' });
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'P2034') {
        throw new ConflictException('Settings changed concurrently. Reload before saving.');
      }
      throw error;
    }
  }
}
