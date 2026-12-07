import type { ListUsersParams } from '@/features/user/types/user-list';

export const USER_ENDPOINTS = {
  list: '/users',
  detail: (userId: string) => `/users/${userId}`,
  create: '/users/create',
  passwordReset: (userId: string) => `/users/${userId}/password-reset`,
  membershipStatus: (userId: string, organizationId: string, action: 'suspend' | 'reactivate' | 'remove') =>
    `/users/${userId}/memberships/${organizationId}/${action}`,
  membershipRoles: (organizationId: string, userId: string) =>
    `/organizations/${organizationId}/users/${userId}/roles`,
  membershipBranches: (userId: string, organizationId: string) =>
    `/users/${userId}/memberships/${organizationId}/branches`,
} as const;

export const userQueryKeys = {
  all: ['users'] as const,
  lists: () => [...userQueryKeys.all, 'list'] as const,
  list: (params: ListUsersParams) => [...userQueryKeys.lists(), params] as const,
  allPages: (params: ListUsersParams) => [...userQueryKeys.lists(), 'all-pages', params] as const,
  detail: (userId: string) => [...userQueryKeys.all, 'detail', userId] as const,
  membershipRoles: (organizationId: string, userId: string) =>
    [...userQueryKeys.all, 'membership-roles', organizationId, userId] as const,
};
