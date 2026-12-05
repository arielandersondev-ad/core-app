import { Body, Controller, Get, Param, Put, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../../auth/presentation/http/guards/jwt-auth.guard.js';
import { GetMembershipRolesUseCase } from '../../application/use-case/get-membership-roles.use-case.js';
import { ReplaceMembershipRolesUseCase } from '../../application/use-case/replace-membership-roles.use-case.js';
import { MembershipRolesParamsDto } from '../dto/membership-roles.params.dto.js';
import { ReplaceMembershipRolesDto } from '../dto/replace-membership-roles.dto.js';
import {
  MembershipRoleAccessGuard,
  type MembershipRoleRequest,
} from './guards/membership-role-access.guard.js';

@Controller('organizations/:organizationId/users/:userId/roles')
@UseGuards(JwtAuthGuard, MembershipRoleAccessGuard)
export class MembershipRoleController {
  constructor(
    private readonly getMembershipRoles: GetMembershipRolesUseCase,
    private readonly replaceMembershipRoles: ReplaceMembershipRolesUseCase,
  ) {}

  @Get()
  get(@Param() params: MembershipRolesParamsDto, @Req() request: MembershipRoleRequest) {
    return this.getMembershipRoles.execute(
      params.organizationId,
      params.userId,
      request.roleAssignmentScope!,
    );
  }

  @Put()
  replace(
    @Param() params: MembershipRolesParamsDto,
    @Body() body: ReplaceMembershipRolesDto,
    @Req() request: MembershipRoleRequest,
  ) {
    const principal = request.user!;
    return this.replaceMembershipRoles.execute({
      organizationId: params.organizationId,
      userId: params.userId,
      roleIds: body.roleIds,
      actor: {
        userId: principal.sub,
        membershipId: principal.membershipId,
        scope: request.roleAssignmentScope!,
      },
    });
  }
}
