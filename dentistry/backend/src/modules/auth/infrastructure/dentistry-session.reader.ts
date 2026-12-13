import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../common/infrastructure/prisma.service.js';
import { MANAGE_APPOINTMENTS_PERMISSION } from '../../appointment/domain/appointment-permissions.js';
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

  async hasOwnerAppointmentPermission(principal: DentistryPrincipal): Promise<boolean> {
    const { Role, Permission, RolePermission, OrganizationMembershipRole } = this.prisma.orm.core;
    const [owner, permission] = await Promise.all([
      Role.first({ organizationId: principal.organizationId, code: 'OWNER', deletedAt: null }),
      Permission.first({ code: MANAGE_APPOINTMENTS_PERMISSION }),
    ]);
    if (!owner || !permission) return false;
    const [membershipRole, grant] = await Promise.all([
      OrganizationMembershipRole.first({ membershipId: principal.membershipId, roleId: owner.id, deletedAt: null }),
      RolePermission.first({ roleId: owner.id, permissionId: permission.id }),
    ]);
    return !!membershipRole && !!grant;
  }
}
