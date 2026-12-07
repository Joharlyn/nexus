import { ForbiddenException } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service';
import { requireWorkspaceMembership } from './workspace-membership';

function fixture() {
  const findFirst = jest.fn();
  const prisma = { workspaceMember: { findFirst } } as unknown as Pick<PrismaService, 'workspaceMember'>;
  return { prisma, findFirst };
}

describe('requireWorkspaceMembership', () => {
  it.each(['OWNER', 'MEMBER'] as const)('preserves %s membership and the exact query projection', async role => {
    const { prisma, findFirst } = fixture();
    const membership = { workspaceId: 'workspace-1', role };
    findFirst.mockResolvedValue(membership);
    await expect(requireWorkspaceMembership(prisma, 'user-1')).resolves.toEqual(membership);
    expect(findFirst).toHaveBeenCalledTimes(1);
    expect(findFirst).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
      select: { workspaceId: true, role: true },
    });
  });

  it('rejects absent membership with the existing forbidden response', async () => {
    const { prisma, findFirst } = fixture();
    findFirst.mockResolvedValue(null);
    const error = await requireWorkspaceMembership(prisma, 'user-1').catch((error: unknown) => error);
    expect(error).toBeInstanceOf(ForbiddenException);
    expect((error as ForbiddenException).getStatus()).toBe(403);
    expect((error as ForbiddenException).message).toBe('The authenticated user does not belong to a workspace.');
  });

  it('propagates database failures without granting access', async () => {
    const { prisma, findFirst } = fixture();
    const error = new Error('database unavailable');
    findFirst.mockRejectedValue(error);
    await expect(requireWorkspaceMembership(prisma, 'user-1')).rejects.toBe(error);
  });

  it('queries membership again on every call rather than caching authorization', async () => {
    const { prisma, findFirst } = fixture();
    findFirst.mockResolvedValueOnce({ workspaceId: 'workspace-1', role: 'MEMBER' }).mockResolvedValueOnce(null);
    await expect(requireWorkspaceMembership(prisma, 'user-1')).resolves.toMatchObject({ workspaceId: 'workspace-1' });
    await expect(requireWorkspaceMembership(prisma, 'user-1')).rejects.toBeInstanceOf(ForbiddenException);
    expect(findFirst).toHaveBeenCalledTimes(2);
  });
});
