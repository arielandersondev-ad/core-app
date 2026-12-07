import { Injectable } from '@nestjs/common';
import type { MembershipRoles, RoleAssignmentScope } from '../../domain/entities/membership-roles.js';
import { MembershipRoleRepository } from '../../domain/repositories/membership-role.repository.js';

@Injectable()
export class GetMembershipRolesUseCase {
  constructor(private readonly membershipRoles: MembershipRoleRepository) {}

  execute(organizationId: string, userId: string, scope: RoleAssignmentScope): Promise<MembershipRoles> {
    return this.membershipRoles.findMembershipRoles(organizationId, userId, scope);
  }
}
