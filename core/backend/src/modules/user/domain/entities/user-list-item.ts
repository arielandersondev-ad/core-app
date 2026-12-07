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
    /** Sucursales asignadas no eliminadas, en el mismo orden que `branchNames` (HAG-144). */
    branchIds: string[];
    branchNames: string[];
    roleNames: string[];
  }[];
};

export type OrganizationUserListScope = {
  organizationId: string;
  branchIds: string[] | null;
};
