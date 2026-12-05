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

export type MembershipRoles = {
  organizationId: string;
  userId: string;
  membershipId: string;
  roles: MembershipRoleItem[];
  assignableRoles: MembershipRoleItem[];
};

export type ReplaceMembershipRolesInput = {
  organizationId: string;
  userId: string;
  roleIds: string[];
  actor: RoleAssignmentActor;
};

export type ReplaceMembershipRolesResult = MembershipRoles & {
  changed: boolean;
};
