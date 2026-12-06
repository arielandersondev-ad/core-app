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
