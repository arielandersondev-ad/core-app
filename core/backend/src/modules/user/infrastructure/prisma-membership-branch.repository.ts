import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../common/infrastructure/prisma.service.js';
import { writeAuditLog } from '../../../common/infrastructure/prisma-audit.writer.js';
import { lockOrganizationQuota } from '../../plan/infrastructure/organization-plan-quota.js';
import type {
  MembershipBranchItem,
  ReplaceMembershipBranchesInput,
  ReplaceMembershipBranchesResult,
} from '../domain/entities/membership-branches.js';
import { MembershipBranchRepository } from '../domain/repositories/membership-branch.repository.js';
import { lockOrganizationRoles } from './organization-role-managers.js';

/** Versión del payload `metadata` de MEMBERSHIP_BRANCHES_REPLACED. */
const MEMBERSHIP_BRANCHES_AUDIT_SCHEMA_VERSION = 1;

const sameSet = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((id) => b.includes(id));

@Injectable()
export class PrismaMembershipBranchRepository extends MembershipBranchRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  replaceMembershipBranches(input: ReplaceMembershipBranchesInput): Promise<ReplaceMembershipBranchesResult> {
    const { organizationId, targetUserId: userId, branchIds, actor, now } = input;

    return this.prisma.transaction(async (tx) => {
      // Mismo orden de bloqueos en todas las operaciones que los toman juntos: primero el
      // de accesos de membresías (roles y estado), luego el de sucursales de la organización
      // (alta, desactivación y reactivación), para que una sucursal no se desactive a la vez.
      await lockOrganizationRoles(tx, organizationId);
      await lockOrganizationQuota(tx, organizationId, 'branches');

      const organization = await tx.orm.core.Organization.first({ id: organizationId });
      const membership = organization && !organization.deletedAt
        ? await tx.orm.core.OrganizationMembership.where({ organizationId, userId, deletedAt: null }).first()
        : null;
      if (!membership) {
        throw new NotFoundException({
          statusCode: 404,
          code: 'MEMBERSHIP_NOT_FOUND',
          message: 'El usuario no pertenece a la organización.',
        });
      }
      const membershipId = String(membership.id);

      const links = await tx.orm.core.OrganizationMembershipBranch.where({
        membershipId: membership.id,
        deletedAt: null,
      }).all();
      const before = [...new Set(links.map((link) => String(link.branchId).toLowerCase()))];

      const branches = await tx.orm.core.Branch.where({ organizationId, deletedAt: null }).all();
      const branchesById = new Map(branches.map((branch) => [String(branch.id).toLowerCase(), branch]));

      const invalid = branchIds.filter((id) => !branchesById.has(id));
      if (invalid.length > 0) {
        throw new BadRequestException({
          statusCode: 400,
          code: 'INVALID_BRANCH',
          branchIds: invalid,
          message: 'Alguna sucursal no existe o no pertenece a la organización.',
        });
      }
      // Una sucursal inactiva ya asignada se puede conservar; no se asigna una nueva.
      const inactive = branchIds.filter(
        (id) => branchesById.get(id)?.status !== 'ACTIVE' && !before.includes(id),
      );
      if (inactive.length > 0) {
        throw new BadRequestException({
          statusCode: 400,
          code: 'BRANCH_INACTIVE',
          branchIds: inactive,
          message: 'No se puede asignar una sucursal inactiva.',
        });
      }
      // Sin una sucursal activa el usuario no tendría dónde trabajar en Dentistry; el alta de
      // usuario también exige al menos una.
      if (!branchIds.some((id) => branchesById.get(id)?.status === 'ACTIVE')) {
        throw new BadRequestException({
          statusCode: 400,
          code: 'BRANCH_REQUIRED',
          message: 'Asigna al menos una sucursal activa.',
        });
      }

      const toItems = (ids: readonly string[]): MembershipBranchItem[] =>
        ids.flatMap((id) => {
          const branch = branchesById.get(id);
          return branch ? [{ id: String(branch.id), name: branch.name, status: branch.status }] : [];
        });

      const added = branchIds.filter((id) => !before.includes(id));
      const removed = before.filter((id) => !branchIds.includes(id));
      if (sameSet(before, branchIds)) {
        return {
          membershipId, organizationId, userId, branches: toItems(branchIds), added: [], removed: [], changed: false,
        };
      }

      for (const link of links) {
        if (removed.includes(String(link.branchId).toLowerCase())) {
          await tx.orm.core.OrganizationMembershipBranch.where({ id: link.id }).update({ deletedAt: now });
        }
      }
      for (const branchId of added) {
        await tx.orm.core.OrganizationMembershipBranch.create({ membershipId: membership.id, branchId });
      }

      await writeAuditLog(tx, {
        organizationId,
        userId: actor.userId,
        actorMembershipId: actor.membershipId,
        action: 'MEMBERSHIP_BRANCHES_REPLACED',
        resource: 'OrganizationMembership',
        resourceId: membershipId,
        ipAddress: input.client.ipAddress ?? undefined,
        userAgent: input.client.userAgent ?? undefined,
        metadata: {
          schemaVersion: MEMBERSHIP_BRANCHES_AUDIT_SCHEMA_VERSION,
          targetUserId: userId,
          before,
          after: branchIds,
          added,
          removed,
        },
      });

      return { membershipId, organizationId, userId, branches: toItems(branchIds), added, removed, changed: true };
    });
  }
}
