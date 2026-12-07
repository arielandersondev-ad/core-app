export type CreateUserItem = {
	email: string;
	firstName: string;
	lastName: string;
	phone?: string;
	password: string;
	organizationId: string;
	branchIds: string[];
	roleIds: string[];  
}

/** Cambios de estado de una membresía (HAG-130). */
export type MembershipStatusAction = 'suspend' | 'reactivate' | 'remove';

export type ChangeMembershipStatusVariables = {
	userId: string;
	organizationId: string;
	action: MembershipStatusAction;
	reason?: string;
};

export type ChangeMembershipStatusResult = {
	membershipId: string;
	organizationId: string;
	userId: string;
	status: string;
	deletedAt: string | null;
	changed: boolean;
	revokedSessions: number;
};

export type ResetUserPasswordVariables = {
	userId: string;
	newPassword: string;
};

/** PUT /users/:userId/memberships/:organizationId/branches (HAG-144). */
export type ReplaceMembershipBranchesVariables = {
  userId: string;
  organizationId: string;
  branchIds: string[];
};

export type ReplaceMembershipBranchesResult = {
  membershipId: string;
  organizationId: string;
  userId: string;
  branches: { id: string; name: string; status: string }[];
  added: string[];
  removed: string[];
  /** false si ya tenía exactamente esas sucursales. */
  changed: boolean;
};
