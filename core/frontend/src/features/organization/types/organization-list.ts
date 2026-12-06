export type OrganizationListItem = Readonly<{
  id: string;
  name: string;
  legalName: string | null;
  taxId: string | null;
  country: string;
  status: string;
  createdAt: string;
}>;

/** Filtros de GET /organizations (HAG-143). */
export type ListOrganizationsParams = {
  page?: number;
  limit?: number;
  search?: string;
  /** ACTIVE o INACTIVE; sin valor, todas. */
  status?: string;
  /** Código ISO de dos letras. */
  country?: string;
};

export type PaginatedOrganizationsResponse = {
  items: OrganizationListItem[];
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
};

/** Totales de sucursales de organizaciones no eliminadas (GET /branches/summary). */
export type BranchSummary = {
  total: number;
  active: number;
};
