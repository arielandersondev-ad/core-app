import type { ListOrganizationsParams } from '../types/organization-list';

export const ORGANIZATION_ENDPOINTS = {
  collection: '/organizations',
  detail: (organizationId: string) => `/organizations/${organizationId}`,
  createSetup: '/organizations/setup',
  branches: (organizationId: string) => `/organizations/${organizationId}/branches`,
  createBranch: '/branches/create',
  branchSummary: '/branches/summary',
  branchStatus: (branchId: string, action: 'deactivate' | 'reactivate') => `/branches/${branchId}/${action}`,
} as const;

export const organizationQueryKeys = {
  all: ['organizations'] as const,

  lists: () => [...organizationQueryKeys.all, 'list'] as const,
  /** Todas las páginas, para los selectores. */
  allPages: () => [...organizationQueryKeys.lists(), 'all-pages'] as const,
  page: (params: ListOrganizationsParams) => [...organizationQueryKeys.lists(), params] as const,
  detail: (organizationId: string) => [...organizationQueryKeys.all, 'detail', organizationId] as const,
  branchSummary: () => [...organizationQueryKeys.all, 'branch-summary'] as const,

  branches: (organizationId: string) => [
    ...organizationQueryKeys.all,
    'branches',
    organizationId,
  ] as const,
};
