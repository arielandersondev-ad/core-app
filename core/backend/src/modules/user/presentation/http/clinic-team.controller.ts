import { Body, Controller, Get, Headers, Param, Patch, UseGuards } from '@nestjs/common';
import { IsIn } from 'class-validator';
import { ClientIp } from '../../../../common/http/client-ip.js';
import type { AuthenticatedPrincipal } from '../../../auth/application/contracts/authenticated-principal.js';
import { clientContext } from '../../../auth/presentation/http/client-context.js';
import { CurrentPrincipal } from '../../../auth/presentation/http/decorators/current-principal.decorator.js';
import { ChangeMembershipStatusUseCase } from '../../application/use-case/change-membership-status.use-case.js';
import { ReplaceMembershipRolesUseCase } from '../../application/use-case/replace-membership-roles.use-case.js';
import { ClinicTeamReader } from '../../infrastructure/clinic-team.js';
import { ReplaceMembershipRolesDto } from '../dto/replace-membership-roles.dto.js';
import { UserIdParamsDto } from '../dto/reset-user-password.dto.js';
import { ClinicTeamGuard } from './guards/clinic-team.guard.js';

class ClinicTeamStatusDto {
  @IsIn(['suspend', 'reactivate'])
  action!: 'suspend' | 'reactivate';
}

@Controller('dentistry/team')
@UseGuards(ClinicTeamGuard)
export class ClinicTeamController {
  constructor(
    private readonly team: ClinicTeamReader,
    private readonly status: ChangeMembershipStatusUseCase,
    private readonly roles: ReplaceMembershipRolesUseCase,
  ) {}

  @Get()
  list(@CurrentPrincipal() actor: AuthenticatedPrincipal) {
    return this.team.list(actor);
  }

  @Patch(':userId/status')
  async changeStatus(
    @CurrentPrincipal() actor: AuthenticatedPrincipal,
    @Param() params: UserIdParamsDto,
    @Body() body: ClinicTeamStatusDto,
    @ClientIp() ip: string | null,
    @Headers('user-agent') userAgent?: string,
  ) {
    const { changed } = await this.status.executeForTeam(
      actor, params.userId, body.action, clientContext(ip, userAgent),
    );
    return { changed };
  }

  @Patch(':userId/roles')
  async replaceRoles(
    @CurrentPrincipal() actor: AuthenticatedPrincipal,
    @Param() params: UserIdParamsDto,
    @Body() body: ReplaceMembershipRolesDto,
  ) {
    const { changed } = await this.roles.execute({
      organizationId: actor.organizationId,
      userId: params.userId,
      roleIds: body.roleIds,
      actor: { userId: actor.sub, membershipId: actor.membershipId, scope: 'organization' },
      team: actor,
    });
    return { changed };
  }
}
