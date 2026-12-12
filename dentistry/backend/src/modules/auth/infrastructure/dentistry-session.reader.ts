import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../common/infrastructure/prisma.service.js';
import type { DentistryPrincipal } from '../application/contracts/dentistry-principal.js';

/** El sid emitido por Core pertenece a un usuario. La membresía concreta también debe seguir vigente. */
@Injectable()
export class DentistrySessionReader {
  constructor(private readonly prisma: PrismaService) {}

  async isActive(sessionId: string, principal: DentistryPrincipal): Promise<boolean> {
    const { AuthSession, OrganizationMembership } = this.prisma.orm.core;
    const [session, membership] = await Promise.all([
      AuthSession.first({ id: sessionId }),
      OrganizationMembership.where({
        id: principal.membershipId,
        userId: principal.sub,
        organizationId: principal.organizationId,
        status: 'ACTIVE',
        deletedAt: null,
      }).first(),
    ]);
    return !!membership && !!session && String(session.userId) === principal.sub &&
      !session.revokedAt && session.expiresAt.getTime() > Date.now();
  }
}
