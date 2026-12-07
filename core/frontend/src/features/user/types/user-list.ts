export type UserListItem = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  status: string;
  createdAt: string;
  memberships: {
    membershipId: string;
    organizationId: string;
    /** Estado de la membresía: ACTIVE, SUSPENDED, INVITED... Las dadas de baja no se listan. */
    status: string;
    organizationName: string;
    /** Sucursales asignadas no eliminadas, en el mismo orden que `branchNames` (HAG-144). */
    branchIds: string[];
    branchNames: string[];
    roleNames: string[];
  }[];
};

export type PaginatedUsersResponse = {
  items: UserListItem[];
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
};

export type ListUsersParams = {
  page?: number;
  limit?: number;
  search?: string;
  status?: string;
  organizationId?: string;
  /** Solo usuarios asignados a esta sucursal (HAG-141). */
  branchId?: string;
  /** `name` (por defecto) o `recent`: los últimos registrados primero (HAG-141). */
  sort?: 'name' | 'recent';
};
