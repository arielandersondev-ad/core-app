export const USER_ENDPOINTS = {
  list: '/users',
  create: '/users/create',
  passwordReset: (userId: string) => `/users/${userId}/password-reset`,
  membershipStatus: (userId: string, organizationId: string, action: 'suspend' | 'reactivate' | 'remove') =>
    `/users/${userId}/memberships/${organizationId}/${action}`,
  membershipRoles: (organizationId: string, userId: string) =>
    `/organizations/${organizationId}/users/${userId}/roles`,
} as const;

export const userQueryKeys = {
  all: ['users'] as const,
  list: () => [...userQueryKeys.all, 'list'] as const,
  membershipRoles: (organizationId: string, userId: string) =>
    [...userQueryKeys.all, 'membership-roles', organizationId, userId] as const,
};
