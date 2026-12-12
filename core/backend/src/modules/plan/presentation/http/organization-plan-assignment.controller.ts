import { Body, Controller, Get, Param, Patch, Put, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../../auth/presentation/http/guards/jwt-auth.guard.js';
import { CoreAccessGuard } from '../../../auth/presentation/http/guards/core-access.guard.js';
import { RequireCoreAccess } from '../../../auth/presentation/http/decorators/require-core-access.decorator.js';
import { CurrentPrincipal } from '../../../auth/presentation/http/decorators/current-principal.decorator.js';
import type { AuthenticatedPrincipal } from '../../../auth/application/contracts/authenticated-principal.js';
import {
  ApplyGoogleCalendarToAssignmentUseCase,
  AssignPlanUseCase,
  ChangePlanAssignmentStatusUseCase,
  ListPlanAssignmentsUseCase,
} from '../../application/use-case/plan-assignment.use-cases.js';
import {
  ApplyGoogleCalendarToAssignmentDto,
  AssignPlanDto,
  ChangePlanAssignmentStatusDto,
  OrganizationPlanAssignmentParamsDto,
} from '../dto/plan-assignment.dto.js';
import { OrganizationParamDto } from '../dto/plan-param.dto.js';

@Controller('organizations')
@UseGuards(JwtAuthGuard, CoreAccessGuard)
export class OrganizationPlanAssignmentController {
  constructor(
    private readonly listAssignments: ListPlanAssignmentsUseCase,
    private readonly assignPlan: AssignPlanUseCase,
    private readonly changeStatus: ChangePlanAssignmentStatusUseCase,
    private readonly applyGoogleCalendar: ApplyGoogleCalendarToAssignmentUseCase,
  ) {}

  @Get(':organizationId/plans')
  @RequireCoreAccess('plans:read')
  list(@Param() params: OrganizationParamDto) {
    return this.listAssignments.execute(params.organizationId);
  }

  @Put(':organizationId/plans/:vertical')
  @RequireCoreAccess('plans:assign')
  assign(@Param() params: OrganizationPlanAssignmentParamsDto, @Body() body: AssignPlanDto) {
    return this.assignPlan.execute({ ...params, ...body });
  }

  @Patch(':organizationId/plans/:vertical/status')
  @RequireCoreAccess('plans:assign')
  status(
    @Param() params: OrganizationPlanAssignmentParamsDto,
    @Body() body: ChangePlanAssignmentStatusDto,
  ) {
    return this.changeStatus.execute({ ...params, ...body });
  }

  @Patch(':organizationId/plans/DENTISTRY/google-calendar')
  @RequireCoreAccess('plans:assign')
  googleCalendar(
    @Param() { organizationId }: OrganizationParamDto,
    @Body() body: ApplyGoogleCalendarToAssignmentDto,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    return this.applyGoogleCalendar.execute({
      organizationId,
      planId: body.planId,
      enabled: body.enabled,
      actorUserId: principal.sub,
      actorMembershipId: principal.membershipId,
    });
  }
}
