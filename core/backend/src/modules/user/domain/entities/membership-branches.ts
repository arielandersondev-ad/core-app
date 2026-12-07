/** Máximo de sucursales por membresía, el mismo que en el alta de usuario. */
export const MAX_BRANCHES_PER_MEMBERSHIP = 20;

export type MembershipBranchItem = {
  id: string;
  name: string;
  /** ACTIVE o INACTIVE: una inactiva solo se conserva si ya estaba asignada. */
  status: string;
};

export type ReplaceMembershipBranchesInput = {
  organizationId: string;
  targetUserId: string;
  /** Sin duplicados y en minúsculas. */
  branchIds: string[];
  actor: { userId: string; membershipId: string };
  client: { ipAddress: string | null; userAgent: string | null };
  now: Date;
};

export type ReplaceMembershipBranchesResult = {
  membershipId: string;
  organizationId: string;
  userId: string;
  branches: MembershipBranchItem[];
  added: string[];
  removed: string[];
  /** false si ya tenía exactamente esas sucursales: no se escribe nada. */
  changed: boolean;
};
