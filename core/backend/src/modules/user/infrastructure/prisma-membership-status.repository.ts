import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../common/infrastructure/prisma.service.js';
import { writeAuditLog } from '../../../common/infrastructure/prisma-audit.writer.js';
import { assertKeepsRoleManager, roleManagerPermissionFor } from '../application/membership-role-rules.js';
import {
  MEMBERSHIP_AUDIT_ACTIONS,
  MEMBERSHIP_STATUSES,
  type ChangeMembershipStatusInput,
  type ChangeMembershipStatusResult,
} from '../domain/entities/membership-status.js';
import { MembershipStatusRepository } from '../domain/repositories/membership-status.repository.js';
import { assertClinicTeamChange } from './clinic-team.js';
import { countRoleManagers, lockOrganizationRoles } from './organization-role-managers.js';

/** Versión del payload `metadata` de MEMBERSHIP_SUSPENDED/REACTIVATED/REMOVED. */
const MEMBERSHIP_STATUS_AUDIT_SCHEMA_VERSION = 1;

function membershipNotFound(): NotFoundException {
  return new NotFoundException({
    statusCode: 404,
    code: 'MEMBERSHIP_NOT_FOUND',
    message: 'El usuario no pertenece a la organización.',
  });
}

function statusConflict(status: string): ConflictException {
  return new ConflictException({
    statusCode: 409,
    code: 'MEMBERSHIP_STATUS_CONFLICT',
    status,
    message: 'La membresía no está en un estado que permita este cambio.',
  });
}

@Injectable()
export class PrismaMembershipStatusRepository extends MembershipStatusRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  changeMembershipStatus(input: ChangeMembershipStatusInput): Promise<ChangeMembershipStatusResult> {
    const { action, organizationId, targetUserId: userId, actor, now } = input;

    return this.prisma.transaction(async (tx) => {
      // Mismo bloqueo que el cambio de roles: ambos pueden dejar a la organización sin
      // propietario y deben verse uno al otro.
      await lockOrganizationRoles(tx, organizationId);
      if (input.team) {
        await assertClinicTeamChange(tx.orm, input.team, organizationId, userId, action);
      }

      const organization = await tx.orm.core.Organization.first({ id: organizationId });
      const membership = organization && !organization.deletedAt
        ? await tx.orm.core.OrganizationMembership.where({ organizationId, userId, deletedAt: null }).first()
        : null;
      if (!membership) throw membershipNotFound();

      const membershipId = String(membership.id);
      const previousStatus = membership.status;
      const unchanged = (): ChangeMembershipStatusResult => ({
        membershipId,
        organizationId,
        userId,
        status: previousStatus,
        deletedAt: null,
        changed: false,
        revokedSessions: 0,
      });

      if (action === 'suspend') {
        if (previousStatus === MEMBERSHIP_STATUSES.suspended) return unchanged();
        if (previousStatus !== MEMBERSHIP_STATUSES.active) throw statusConflict(previousStatus);
      } else if (action === 'reactivate') {
        if (previousStatus === MEMBERSHIP_STATUSES.active) return unchanged();
        if (previousStatus !== MEMBERSHIP_STATUSES.suspended) throw statusConflict(previousStatus);
        // El login exige exactamente una membresía activa: con dos, el usuario no podría
        // entrar en ninguna.
        const active = await tx.orm.core.OrganizationMembership.where({
          userId,
          deletedAt: null,
          status: MEMBERSHIP_STATUSES.active,
        }).all();
        if (active.some((row) => String(row.id) !== membershipId)) {
          throw new ConflictException({
            statusCode: 409,
            code: 'USER_HAS_ACTIVE_MEMBERSHIP',
            message: 'El usuario ya tiene una membresía activa en otra organización.',
          });
        }
      }

      // Suspender o dar de baja una membresía activa no puede dejar sin propietario a una
      // organización que lo tenía (misma regla que el cambio de roles, HAG-106).
      if (action !== 'reactivate' && previousStatus === MEMBERSHIP_STATUSES.active) {
        const managerPermission = roleManagerPermissionFor(organizationId);
        const before = await countRoleManagers(tx.orm, organizationId, managerPermission, null);
        const after = await countRoleManagers(tx.orm, organizationId, managerPermission, {
          membershipId,
          roleIds: [],
        });
        assertKeepsRoleManager(before, after);
      }

      let status = previousStatus;
      let deletedAt: Date | null = null;
      let removedBranchLinks = 0;
      let removedRoleLinks = 0;
      if (action === 'remove') {
        deletedAt = now;
        await tx.orm.core.OrganizationMembership.where({ id: membership.id }).update({ deletedAt: now });
        removedBranchLinks = await tx.orm.core.OrganizationMembershipBranch.where({
          membershipId: membership.id,
          deletedAt: null,
        }).updateAndCount({ deletedAt: now });
        removedRoleLinks = await tx.orm.core.OrganizationMembershipRole.where({
          membershipId: membership.id,
          deletedAt: null,
        }).updateAndCount({ deletedAt: now });
      } else {
        status = action === 'suspend' ? MEMBERSHIP_STATUSES.suspended : MEMBERSHIP_STATUSES.active;
        await tx.orm.core.OrganizationMembership.where({ id: membership.id }).update({ status });
      }

      // Las sesiones son del usuario, no de la membresía, y el refresh vuelve a resolver la
      // membresía activa: se revocan siempre al quitar acceso, para que una sesión abierta
      // en esta organización no siga viva en otra.
      const revokedSessions = action === 'reactivate'
        ? 0
        : await tx.orm.core.AuthSession.where({ userId, revokedAt: null }).updateAndCount({ revokedAt: now });

      await writeAuditLog(tx, {
        organizationId,
        userId: actor.userId,
        actorMembershipId: actor.membershipId,
        action: MEMBERSHIP_AUDIT_ACTIONS[action],
        resource: 'OrganizationMembership',
        resourceId: membershipId,
        ipAddress: input.client.ipAddress ?? undefined,
        userAgent: input.client.userAgent ?? undefined,
        metadata: {
          schemaVersion: MEMBERSHIP_STATUS_AUDIT_SCHEMA_VERSION,
          targetUserId: userId,
          ...(input.team ? { source: 'dentistry' } : {}),
          previousStatus,
          status,
          reason: input.reason,
          revokedSessions,
          ...(action === 'remove' ? { removedBranchLinks, removedRoleLinks } : {}),
        },
      });

      return { membershipId, organizationId, userId, status, deletedAt, changed: true, revokedSessions };
    });
  }
}
