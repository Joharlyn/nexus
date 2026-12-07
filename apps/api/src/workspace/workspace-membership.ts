import { ForbiddenException } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service';

/** Resolve the existing current-workspace convention for an authenticated user.
 * Role-specific authorization remains the responsibility of each caller.
 */
export async function requireWorkspaceMembership(
  prisma: Pick<PrismaService, 'workspaceMember'>,
  userId: string,
) {
  const membership = await prisma.workspaceMember.findFirst({
    where: { userId },
    select: { workspaceId: true, role: true },
  });

  if (!membership) {
    throw new ForbiddenException(
      'The authenticated user does not belong to a workspace.',
    );
  }

  return membership;
}
