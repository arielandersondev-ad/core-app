import { api } from '@/infrastructure/http/api';
import { ORGANIZATION_ENDPOINTS } from '../api/endpoints';
import type { OrganizationListItem } from '../types/organization-list';
import type { OrganizationSetupPayload } from '../types/organization-setup';
import type { Branch, CreateBranchPayload, branchMinimalList } from '../types/branch';

export const organizationService = {
  async list(): Promise<OrganizationListItem[]> {
    const { data } = await api.get<OrganizationListItem[] | { items?: OrganizationListItem[] }>(
      ORGANIZATION_ENDPOINTS.collection,
    );

    if (Array.isArray(data)) {
      return data;
    }

    return Array.isArray(data?.items) ? data.items : [];
  },

  async createSetup(data: OrganizationSetupPayload): Promise<void> {
    await api.post(ORGANIZATION_ENDPOINTS.createSetup, data);
  },

  async branchList(organizationId: string): Promise <branchMinimalList[]> {
    const {data} = await api.get<branchMinimalList[]>(ORGANIZATION_ENDPOINTS.branches(organizationId))
    return data
  },

  /** Crea una sucursal en una organización existente (HAG-128). */
  async createBranch(payload: CreateBranchPayload): Promise<Branch> {
    const { data } = await api.post<Branch>(ORGANIZATION_ENDPOINTS.createBranch, payload);
    return data;
  },
};
