export type MembershipRoleItem = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  scope: 'ORGANIZATION' | 'GLOBAL';
  assignable: boolean;
};

export type MembershipRoles = {
  organizationId: string;
  userId: string;
  membershipId: string;
  roles: MembershipRoleItem[];
  assignableRoles: MembershipRoleItem[];
};

export type ReplaceMembershipRolesResult = MembershipRoles & {
  changed: boolean;
};

export type ReplaceMembershipRolesVariables = {
  organizationId: string;
  userId: string;
  roleIds: string[];
};
