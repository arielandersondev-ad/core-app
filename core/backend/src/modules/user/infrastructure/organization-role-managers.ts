import type { TransactionContext } from '../../../common/infrastructure/prisma-tx.js';
import { db } from '../../../prisma/db.js';
import { isRoleValidForOrganization } from '../application/membership-role-rules.js';

type Orm = TransactionContext['orm'];

/**
 * Bloqueo transaccional de los cambios de acceso de las membresías de una organización:
 * roles (HAG-106) y estado (HAG-130). Comparten la clave porque protegen la misma regla:
 * sin él, dos operaciones simultáneas verían cada una al otro administrador y dejarían la
 * organización sin ninguno.
 */
export async function lockOrganizationRoles(tx: TransactionContext, organizationId: string): Promise<void> {
  const lockKey = `core:organization-roles:${organizationId}`;
  await tx.execute(
    db.raw.sql`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))::text AS locked`
      .returnsRow({ locked: 'pg/text@1' })
      .build(),
  );
}

/**
 * Cuenta las membresías activas de la organización que conservan el permiso de administrar
 * roles. `override` sustituye los roles de una membresía por los que tendría tras el cambio
 * (una lista vacía la deja fuera del conteo).
 */
export async function countRoleManagers(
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
    if (
      role &&
      isRoleValidForOrganization(
        {
          id: String(role.id),
          organizationId: role.organizationId === null ? null : String(role.organizationId),
          deletedAt: role.deletedAt,
        },
        organizationId,
      )
    ) {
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
