export type MembershipRoleItem = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  scope: 'ORGANIZATION' | 'GLOBAL';
  assignable: boolean;
};

/** Vínculo con un rol que ya no es válido: no da permisos y se retira al guardar. */
export type MembershipRetiredRole = {
  id: string;
  code: string | null;
  name: string | null;
  reason: 'DELETED' | 'NOT_FOUND' | 'OTHER_ORGANIZATION';
};

export type MembershipRoles = {
  organizationId: string;
  userId: string;
  membershipId: string;
  roles: MembershipRoleItem[];
  assignableRoles: MembershipRoleItem[];
  /** Opcional por compatibilidad con un backend anterior a HAG-117. */
  retiredRoles?: MembershipRetiredRole[];
};

export type ReplaceMembershipRolesResult = MembershipRoles & {
  changed: boolean;
};

export type ReplaceMembershipRolesVariables = {
  organizationId: string;
  userId: string;
  roleIds: string[];
};
