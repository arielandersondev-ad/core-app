import { api } from '@/infrastructure/http/api';
import { ORGANIZATION_ENDPOINTS } from '../api/endpoints';
import { isAxiosError } from 'axios';
import type {
  BranchSummary,
  ListOrganizationsParams,
  OrganizationListItem,
  PaginatedOrganizationsResponse,
} from '../types/organization-list';
import type { OrganizationSetupPayload } from '../types/organization-setup';
import type {
  Branch,
  BranchStatusAction,
  ChangeBranchStatusResult,
  CreateBranchPayload,
} from '../types/branch';

/** Tamaño máximo de página que acepta GET /organizations. */
const MAX_PAGE_SIZE = 100;

export const organizationService = {
  /** Una página filtrada; `total` es el total real del filtro (HAG-143). */
  async listPaginated(params: ListOrganizationsParams = {}): Promise<PaginatedOrganizationsResponse> {
    const { page = 1, limit = 15, search, status, country } = params;
    const { data } = await api.get<PaginatedOrganizationsResponse>(ORGANIZATION_ENDPOINTS.collection, {
      params: {
        page,
        limit,
        search: search?.trim() || undefined,
        status: status || undefined,
        country: country || undefined,
      },
    });
    return data;
  },

  /**
   * Todas las organizaciones, para los selectores (HAG-143). El backend limita cada página a
   * MAX_PAGE_SIZE (100).
   */
  async listAll(): Promise<OrganizationListItem[]> {
    const items: OrganizationListItem[] = [];
    for (let page = 1; ; page += 1) {
      const res = await organizationService.listPaginated({ page, limit: MAX_PAGE_SIZE });
      items.push(...res.items);
      if (!res.hasMore || res.items.length === 0) return items;
    }
  },

  /** Una organización (HAG-143). null si no existe o está eliminada (404). */
  async getById(organizationId: string): Promise<OrganizationListItem | null> {
    try {
      const { data } = await api.get<OrganizationListItem>(ORGANIZATION_ENDPOINTS.detail(organizationId));
      return data;
    } catch (error) {
      if (isAxiosError(error) && error.response?.status === 404) return null;
      throw error;
    }
  },

  /** Totales de sucursales para el panel (HAG-143). */
  async branchSummary(): Promise<BranchSummary> {
    const { data } = await api.get<BranchSummary>(ORGANIZATION_ENDPOINTS.branchSummary);
    return data;
  },

  async createSetup(data: OrganizationSetupPayload): Promise<void> {
    await api.post(ORGANIZATION_ENDPOINTS.createSetup, data);
  },

  async branchList(organizationId: string): Promise<Branch[]> {
    const { data } = await api.get<Branch[]>(ORGANIZATION_ENDPOINTS.branches(organizationId));
    return data;
  },

  /** Crea una sucursal en una organización existente (HAG-128). */
  async createBranch(payload: CreateBranchPayload): Promise<Branch> {
    const { data } = await api.post<Branch>(ORGANIZATION_ENDPOINTS.createBranch, payload);
    return data;
  },

  /** Desactiva o reactiva una sucursal (HAG-142). */
  async changeBranchStatus({
    branchId,
    action,
    reason,
  }: {
    branchId: string;
    action: BranchStatusAction;
    reason?: string;
  }): Promise<ChangeBranchStatusResult> {
    const { data } = await api.post<ChangeBranchStatusResult>(
      ORGANIZATION_ENDPOINTS.branchStatus(branchId, action),
      reason ? { reason } : {},
    );
    return data;
  },
};
