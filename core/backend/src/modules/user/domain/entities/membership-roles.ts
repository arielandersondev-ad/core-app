import type { AuthenticatedPrincipal } from '../../../auth/application/contracts/authenticated-principal.js';

/**
 * Quién cambia los roles de una membresía:
 * - `platform`: un usuario de Core (organización administradora con `users:update`).
 *   Puede asignar roles de la organización y roles globales en cualquier organización.
 * - `organization`: el propietario de la organización (`users:roles:assign:organization`).
 *   Solo en su organización y solo con roles propios de ella.
 */
export type RoleAssignmentScope = 'platform' | 'organization';

export type RoleAssignmentActor = {
  userId: string;
  membershipId: string;
  scope: RoleAssignmentScope;
};

export type MembershipRoleItem = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  /** `GLOBAL` cuando el rol no pertenece a una organización (`Role.organizationId` NULL). */
  scope: 'ORGANIZATION' | 'GLOBAL';
  /** Si quien consulta puede quitarlo o asignarlo. */
  assignable: boolean;
};

/** Motivo por el que un vínculo de la membresía ya no es un rol válido (HAG-117). */
export type RetiredRoleReason = 'DELETED' | 'NOT_FOUND' | 'OTHER_ORGANIZATION';

/**
 * Vínculo con un rol que ya no es válido. No concede permisos; se retira al guardar.
 * `code` y `name` son null si el rol ya no existe.
 */
export type MembershipRetiredRole = {
  id: string;
  code: string | null;
  name: string | null;
  reason: RetiredRoleReason;
};

export type MembershipRoles = {
  organizationId: string;
  userId: string;
  membershipId: string;
  roles: MembershipRoleItem[];
  assignableRoles: MembershipRoleItem[];
  /** Vínculos que se retirarán al guardar. Vacío después de guardar. */
  retiredRoles: MembershipRetiredRole[];
};

export type ReplaceMembershipRolesInput = {
  team?: AuthenticatedPrincipal;
  organizationId: string;
  userId: string;
  roleIds: string[];
  actor: RoleAssignmentActor;
};

export type ReplaceMembershipRolesResult = MembershipRoles & {
  changed: boolean;
};
