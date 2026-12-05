import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../common/infrastructure/prisma.service.js';
import { memberDisplayName } from '../domain/member.js';
import {
  PRACTITIONER_PERMISSION,
  type Practitioner,
  type PractitionerScope,
} from '../domain/practitioner.js';
import { PractitionerDirectory } from '../domain/repositories/practitioner.directory.js';

/**
 * Lee de Core (por id, sin FK cruzadas) las membresías activas de la organización
 * asignadas a las sucursales pedidas y cuyo rol concede el permiso clínico.
 * Aplica los mismos filtros que Core al emitir el token: membresía, usuario,
 * sucursal y rol vigentes.
 */
@Injectable()
export class PrismaPractitionerDirectory extends PractitionerDirectory {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async list(scope: PractitionerScope): Promise<Practitioner[]> {
    const core = this.prisma.orm.core;
    const requestedBranchIds = [...new Set(scope.branchIds)];
    if (requestedBranchIds.length === 0) return [];

    const permission = await core.Permission.first({ code: PRACTITIONER_PERMISSION });
    if (!permission) return [];

    const branches = await core.Branch.where({
      organizationId: scope.organizationId,
      status: 'ACTIVE',
      deletedAt: null,
    })
      .where((branch) => branch.id.in(requestedBranchIds))
      .all();
    const branchIds = branches.map((branch) => String(branch.id));
    if (branchIds.length === 0) return [];

    const rolePermissions = await core.RolePermission.where({
      permissionId: permission.id,
    }).all();
    const grantingRoleIds = rolePermissions.map((row) => String(row.roleId));
    if (grantingRoleIds.length === 0) return [];
    const roles = (
      await core.Role.where({ deletedAt: null })
        .where((role) => role.id.in(grantingRoleIds))
        .all()
    ).filter(
      (role) =>
        role.organizationId === null || role.organizationId === scope.organizationId,
    );
    const roleNames = new Map(roles.map((role) => [String(role.id), role.name]));
    if (roleNames.size === 0) return [];

    const membershipBranches = await core.OrganizationMembershipBranch.where({
      deletedAt: null,
    })
      .where((row) => row.branchId.in(branchIds))
      .all();
    const branchesByMembership = new Map<string, Set<string>>();
    for (const row of membershipBranches) {
      const membershipId = String(row.membershipId);
      const set = branchesByMembership.get(membershipId) ?? new Set<string>();
      set.add(String(row.branchId));
      branchesByMembership.set(membershipId, set);
    }
    if (branchesByMembership.size === 0) return [];

    const membershipRoles = await core.OrganizationMembershipRole.where({
      deletedAt: null,
    })
      .where((row) => row.membershipId.in([...branchesByMembership.keys()]))
      .where((row) => row.roleId.in([...roleNames.keys()]))
      .all();
    const roleByMembership = new Map<string, string>();
    for (const row of membershipRoles) {
      const name = roleNames.get(String(row.roleId));
      const membershipId = String(row.membershipId);
      const current = roleByMembership.get(membershipId);
      // Con varios roles clínicos se muestra uno estable (el primero por nombre).
      if (name && (!current || name.localeCompare(current, 'es') < 0)) {
        roleByMembership.set(membershipId, name);
      }
    }
    if (roleByMembership.size === 0) return [];

    const memberships = await core.OrganizationMembership.where({
      organizationId: scope.organizationId,
      status: 'ACTIVE',
      deletedAt: null,
    })
      .where((membership) => membership.id.in([...roleByMembership.keys()]))
      .all();
    if (memberships.length === 0) return [];

    const users = await core.User.where({ status: 'ACTIVE', deletedAt: null })
      .where((user) =>
        user.id.in([...new Set(memberships.map((membership) => String(membership.userId)))]),
      )
      .all();
    const userById = new Map(users.map((user) => [String(user.id), user]));

    const practitioners: Practitioner[] = [];
    for (const membership of memberships) {
      const user = userById.get(String(membership.userId));
      if (!user) continue;
      const membershipId = String(membership.id);
      practitioners.push({
        membershipId,
        displayName: memberDisplayName(user),
        roleName: roleByMembership.get(membershipId) ?? null,
        branchIds: [...(branchesByMembership.get(membershipId) ?? [])].sort(),
      });
    }
    return practitioners.sort((a, b) => a.displayName.localeCompare(b.displayName, 'es'));
  }
}
