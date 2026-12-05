import { ConflictException, ForbiddenException, BadRequestException } from '@nestjs/common';
import type { RoleAssignmentScope } from '../domain/entities/membership-roles.js';

/** Permiso del propietario: gestionar los roles de las membresías de su organización. */
export const ORGANIZATION_ROLE_MANAGER_PERMISSION = 'users:roles:assign:organization';
/** Permiso de Core (organización administradora) para editar usuarios de cualquier organización. */
export const PLATFORM_ROLE_MANAGER_PERMISSION = 'users:update';

export const MAX_ROLES_PER_MEMBERSHIP = 50;

export function coreAdminOrganizationId(): string | null {
  return process.env.CORE_ADMIN_ORGANIZATION_ID?.trim() || null;
}

/**
 * Permiso que identifica a quien administra los roles de una organización. La organización
 * administradora se gobierna con el permiso de Core; las demás, con el del propietario.
 */
export function roleManagerPermissionFor(organizationId: string): string {
  return organizationId === coreAdminOrganizationId()
    ? PLATFORM_ROLE_MANAGER_PERMISSION
    : ORGANIZATION_ROLE_MANAGER_PERMISSION;
}

export type RoleRow = {
  id: string;
  organizationId: string | null;
  deletedAt: Date | null;
};

/** Rol utilizable en la organización: no eliminado y propio de ella o global. */
export function isRoleValidForOrganization(role: RoleRow | null, organizationId: string): boolean {
  return !!role &&
    !role.deletedAt &&
    (role.organizationId === null || role.organizationId === organizationId);
}

/**
 * Calcula el conjunto final de roles. Un propietario no concede ni retira roles globales:
 * los que la membresía ya tenía se conservan aunque no vengan en la petición.
 */
export function resolveFinalRoleIds(input: {
  organizationId: string;
  scope: RoleAssignmentScope;
  requested: readonly string[];
  requestedRoles: ReadonlyMap<string, RoleRow | null>;
  currentRoleIds: readonly string[];
  currentRoles: ReadonlyMap<string, RoleRow | null>;
}): string[] {
  const final = new Set<string>();

  for (const roleId of new Set(input.requested)) {
    const role = input.requestedRoles.get(roleId) ?? null;
    if (!isRoleValidForOrganization(role, input.organizationId)) {
      throw new BadRequestException({
        statusCode: 400,
        code: 'INVALID_ROLE',
        roleId,
        message: 'El rol no existe o no pertenece a la organización.',
      });
    }
    const alreadyAssigned = input.currentRoleIds.includes(roleId);
    if (input.scope === 'organization' && role!.organizationId === null && !alreadyAssigned) {
      throw new ForbiddenException({
        statusCode: 403,
        code: 'ROLE_NOT_ASSIGNABLE',
        roleId,
        message: 'Solo Core puede asignar roles globales.',
      });
    }
    final.add(roleId);
  }

  if (input.scope === 'organization') {
    for (const roleId of input.currentRoleIds) {
      if (input.currentRoles.get(roleId)?.organizationId === null) final.add(roleId);
    }
  }

  return [...final].sort();
}

/** Impide dejar sin administrador de roles a una organización que lo tenía. */
export function assertKeepsRoleManager(before: number, after: number): void {
  if (before > 0 && after === 0) {
    throw new ConflictException({
      statusCode: 409,
      code: 'LAST_ORGANIZATION_OWNER',
      message: 'La organización debe conservar al menos un propietario activo.',
    });
  }
}
