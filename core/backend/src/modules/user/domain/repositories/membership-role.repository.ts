import type {
  MembershipRoles,
  ReplaceMembershipRolesInput,
  ReplaceMembershipRolesResult,
  RoleAssignmentScope,
} from '../entities/membership-roles.js';

export abstract class MembershipRoleRepository {
  abstract findMembershipRoles(
    organizationId: string,
    userId: string,
    scope: RoleAssignmentScope,
  ): Promise<MembershipRoles>;

  abstract replaceMembershipRoles(
    input: ReplaceMembershipRolesInput,
  ): Promise<ReplaceMembershipRolesResult>;
}
