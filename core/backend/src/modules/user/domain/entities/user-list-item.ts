export type UserListItem = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  status: string;
  createdAt: Date;
  memberships: {
    membershipId: string;
    organizationId: string;
    /** Estado de la membresía (ACTIVE, SUSPENDED...); las dadas de baja no se listan. */
    status: string;
    organizationName: string;
    branchNames: string[];
    roleNames: string[];
  }[];
};

export type OrganizationUserListScope = {
  organizationId: string;
  branchIds: string[] | null;
};
