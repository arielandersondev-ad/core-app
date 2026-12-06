import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../common/infrastructure/prisma.service.js';
import { writeAuditLog } from '../../../common/infrastructure/prisma-audit.writer.js';
import type { TransactionContext } from '../../../common/infrastructure/prisma-tx.js';
import { db } from '../../../prisma/db.js';
import {
  assertKeepsRoleManager,
  isRoleValidForOrganization,
  resolveFinalRoleIds,
  retiredRoleReason,
  roleManagerPermissionFor,
  type RoleRow,
} from '../application/membership-role-rules.js';
import type {
  MembershipRetiredRole,
  MembershipRoleItem,
  MembershipRoles,
  ReplaceMembershipRolesInput,
  ReplaceMembershipRolesResult,
  RoleAssignmentScope,
} from '../domain/entities/membership-roles.js';
import { MembershipRoleRepository } from '../domain/repositories/membership-role.repository.js';

type Orm = TransactionContext['orm'];

type FullRoleRow = RoleRow & {
  code: string;
  name: string;
  description: string | null;
};

@Injectable()
export class PrismaMembershipRoleRepository extends MembershipRoleRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async findMembershipRoles(
    organizationId: string,
    userId: string,
    scope: RoleAssignmentScope,
  ): Promise<MembershipRoles> {
    const orm = this.prisma.orm as Orm;
    const membership = await findMembership(orm, organizationId, userId);
    const currentRoleIds = await activeRoleIds(orm, membership.id);
    return describe(orm, organizationId, userId, membership.id, currentRoleIds, scope);
  }

  async replaceMembershipRoles(
    input: ReplaceMembershipRolesInput,
  ): Promise<ReplaceMembershipRolesResult> {
    const { organizationId, userId, actor } = input;

    return this.prisma.transaction(async (tx) => {
      // Serializa los cambios de roles de la organización: sin el bloqueo, dos propietarios
      // quitándose el rol a la vez verían cada uno al otro y la dejarían sin propietario.
      await lockOrganizationRoles(tx, organizationId);

      const membership = await findMembership(tx.orm, organizationId, userId);
      const links = await tx.orm.core.OrganizationMembershipRole.where({
        membershipId: membership.id,
        deletedAt: null,
      }).all();
      const currentRoleIds = [...new Set(links.map((link) => String(link.roleId)))].sort();

      const currentRoles = await loadRoles(tx.orm, currentRoleIds);
      const requestedRoles = await loadRoles(tx.orm, input.roleIds);
      const finalRoleIds = resolveFinalRoleIds({
        organizationId,
        scope: actor.scope,
        requested: input.roleIds,
        requestedRoles,
        currentRoleIds,
        currentRoles,
      });

      const removed = currentRoleIds.filter((roleId) => !finalRoleIds.includes(roleId));
      const retired = retiredRoles(currentRoleIds, currentRoles, organizationId)
        .map((role) => ({ roleId: role.id, reason: role.reason }));
      const added = finalRoleIds.filter((roleId) => !currentRoleIds.includes(roleId));

      if (removed.length === 0 && added.length === 0) {
        const unchanged = await describe(tx.orm, organizationId, userId, membership.id, currentRoleIds, actor.scope);
        return { ...unchanged, changed: false };
      }

      const managerPermission = roleManagerPermissionFor(organizationId);
      const before = await countRoleManagers(tx.orm, organizationId, managerPermission, null);
      const after = await countRoleManagers(tx.orm, organizationId, managerPermission, {
        membershipId: membership.id,
        roleIds: finalRoleIds,
      });
      assertKeepsRoleManager(before, after);

      const now = new Date();
      for (const link of links) {
        if (removed.includes(String(link.roleId))) {
          await tx.orm.core.OrganizationMembershipRole.where({ id: link.id }).update({ deletedAt: now });
        }
      }
      for (const roleId of added) {
        await tx.orm.core.OrganizationMembershipRole.create({ membershipId: membership.id, roleId });
      }

      await writeAuditLog(tx, {
        organizationId,
        userId: actor.userId,
        actorMembershipId: actor.membershipId,
        action: 'MEMBERSHIP_ROLES_REPLACED',
        resource: 'OrganizationMembership',
        resourceId: membership.id,
        metadata: {
          schemaVersion: 1,
          targetUserId: userId,
          scope: actor.scope,
          before: currentRoleIds,
          after: finalRoleIds,
          added,
          removed,
          // Subconjunto de `removed`: vínculos a roles que ya no eran válidos (HAG-117).
          retired,
        },
      });

      const result = await describe(tx.orm, organizationId, userId, membership.id, finalRoleIds, actor.scope);
      return { ...result, changed: true };
    });
  }
}

async function lockOrganizationRoles(tx: TransactionContext, organizationId: string): Promise<void> {
  const lockKey = `core:organization-roles:${organizationId}`;
  await tx.execute(
    db.raw.sql`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))::text AS locked`
      .returnsRow({ locked: 'pg/text@1' })
      .build(),
  );
}

async function findMembership(orm: Orm, organizationId: string, userId: string) {
  const organization = await orm.core.Organization.first({ id: organizationId });
  const membership = organization && !organization.deletedAt
    ? await orm.core.OrganizationMembership.where({
        organizationId,
        userId,
        deletedAt: null,
      }).first()
    : null;
  if (!membership) {
    throw new NotFoundException({
      statusCode: 404,
      code: 'MEMBERSHIP_NOT_FOUND',
      message: 'El usuario no pertenece a la organización.',
    });
  }
  return { id: String(membership.id) };
}

async function activeRoleIds(orm: Orm, membershipId: string): Promise<string[]> {
  const links = await orm.core.OrganizationMembershipRole.where({ membershipId, deletedAt: null }).all();
  return [...new Set(links.map((link) => String(link.roleId)))].sort();
}

async function loadRoles(orm: Orm, roleIds: readonly string[]): Promise<Map<string, FullRoleRow | null>> {
  const roles = new Map<string, FullRoleRow | null>();
  for (const roleId of new Set(roleIds)) {
    const role = await orm.core.Role.first({ id: roleId });
    roles.set(roleId, role ? toRoleRow(role) : null);
  }
  return roles;
}

function toRoleRow(role: {
  id: unknown;
  organizationId: unknown;
  deletedAt: Date | null;
  code: string;
  name: string;
  description: string | null;
}): FullRoleRow {
  return {
    id: String(role.id),
    organizationId: role.organizationId === null ? null : String(role.organizationId),
    deletedAt: role.deletedAt,
    code: role.code,
    name: role.name,
    description: role.description,
  };
}

function toItem(role: FullRoleRow, scope: RoleAssignmentScope): MembershipRoleItem {
  const global = role.organizationId === null;
  return {
    id: role.id,
    code: role.code,
    name: role.name,
    description: role.description,
    scope: global ? 'GLOBAL' : 'ORGANIZATION',
    assignable: scope === 'platform' || !global,
  };
}

const byName = (a: MembershipRoleItem, b: MembershipRoleItem) =>
  a.name.localeCompare(b.name, 'es') || a.id.localeCompare(b.id);

async function describe(
  orm: Orm,
  organizationId: string,
  userId: string,
  membershipId: string,
  roleIds: readonly string[],
  scope: RoleAssignmentScope,
): Promise<MembershipRoles> {
  const assigned = await loadRoles(orm, roleIds);
  const roles = [...assigned.values()]
    .filter((role): role is FullRoleRow => isRoleValidForOrganization(role, organizationId))
    .map((role) => toItem(role, scope))
    .sort(byName);

  const candidates = await orm.core.Role.where({ organizationId, deletedAt: null }).all();
  if (scope === 'platform') {
    candidates.push(...await orm.core.Role.where({ organizationId: null, deletedAt: null }).all());
  }
  const assignableRoles = candidates
    .map((role) => toItem(toRoleRow(role), scope))
    .sort(byName);

  return {
    organizationId,
    userId,
    membershipId,
    roles,
    assignableRoles,
    retiredRoles: retiredRoles(roleIds, assigned, organizationId),
  };
}

function retiredRoles(
  roleIds: readonly string[],
  roles: ReadonlyMap<string, FullRoleRow | null>,
  organizationId: string,
): MembershipRetiredRole[] {
  const retired: MembershipRetiredRole[] = [];
  for (const id of roleIds) {
    const role = roles.get(id) ?? null;
    const reason = retiredRoleReason(role, organizationId);
    if (reason) retired.push({ id, code: role?.code ?? null, name: role?.name ?? null, reason });
  }
  return retired.sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * Cuenta las membresías activas de la organización que conservan el permiso de administrar
 * roles. `override` sustituye los roles de una membresía por los que tendría tras el cambio.
 */
async function countRoleManagers(
  orm: Orm,
  organizationId: string,
  permissionCode: string,
  override: { membershipId: string; roleIds: readonly string[] } | null,
): Promise<number> {
  const permission = await orm.core.Permission.first({ code: permissionCode });
  if (!permission) return 0;

  const grants = await orm.core.RolePermission.where({ permissionId: permission.id }).all();
  const managerRoleIds = new Set<string>();
  for (const grant of grants) {
    const role = await orm.core.Role.first({ id: grant.roleId });
    if (role && isRoleValidForOrganization(toRoleRow(role), organizationId)) {
      managerRoleIds.add(String(role.id));
    }
  }

  const candidates = new Set<string>();
  for (const roleId of managerRoleIds) {
    const links = await orm.core.OrganizationMembershipRole.where({ roleId, deletedAt: null }).all();
    for (const link of links) candidates.add(String(link.membershipId));
  }
  if (override) {
    candidates.delete(override.membershipId);
    if (override.roleIds.some((roleId) => managerRoleIds.has(roleId))) {
      candidates.add(override.membershipId);
    }
  }

  let managers = 0;
  for (const membershipId of candidates) {
    const membership = await orm.core.OrganizationMembership.first({ id: membershipId });
    if (
      membership &&
      !membership.deletedAt &&
      membership.status === 'ACTIVE' &&
      String(membership.organizationId) === organizationId
    ) {
      managers += 1;
    }
  }
  return managers;
}
