import { Body, Controller, Get, Headers, HttpCode, HttpStatus, Param, Post, UseGuards } from '@nestjs/common';
import { CreateBranchUseCase } from '../../application/use-case/create-branch.use-case.js';
import { ChangeBranchStatusUseCase } from '../../application/use-case/change-branch-status.use-case.js';
import { GetBranchSummaryUseCase } from '../../application/use-case/get-branch-summary.use-case.js';
import { CreateBranchRequestDto } from '../dto/create-branch-request.dto.js';
import { BranchIdParamsDto, BranchStatusChangeDto } from '../dto/branch-status.dto.js';
import type { BranchStatusAction } from '../../domain/entities/branch-status.js';
import { JwtAuthGuard } from '../../../auth/presentation/http/guards/jwt-auth.guard.js';
import { CoreAccessGuard } from '../../../auth/presentation/http/guards/core-access.guard.js';
import { RequireCoreAccess } from '../../../auth/presentation/http/decorators/require-core-access.decorator.js';
import { CurrentPrincipal } from '../../../auth/presentation/http/decorators/current-principal.decorator.js';
import { clientContext } from '../../../auth/presentation/http/client-context.js';
import { ClientIp } from '../../../../common/http/client-ip.js';
import type { AuthenticatedPrincipal } from '../../../auth/application/contracts/authenticated-principal.js';

@Controller('branches')
@UseGuards(JwtAuthGuard, CoreAccessGuard)
export class BranchController {
  constructor(
    private readonly createBranchUseCase: CreateBranchUseCase,
    private readonly changeBranchStatusUseCase: ChangeBranchStatusUseCase,
    private readonly getBranchSummaryUseCase: GetBranchSummaryUseCase,
  ) {}

  /**
   * Totales de sucursales (`total`, `active`) de organizaciones no eliminadas para el panel
   * (HAG-143). Mismo permiso que el listado de sucursales de una organización.
   */
  @Get('summary')
  @RequireCoreAccess('organizations:read')
  getSummary() {
    return this.getBranchSummaryUseCase.execute();
  }

  /**
   * Crea una sucursal en una organización existente (HAG-128). Errores con `code`:
   * 400 `INVALID_TIMEZONE`, 403 `PLAN_LIMIT_REACHED`, 404 `ORGANIZATION_NOT_FOUND`,
   * 409 `BRANCH_CODE_ALREADY_EXISTS`; los de validación del cuerpo son 400 sin `code`.
   */
  @Post('create')
  @RequireCoreAccess('branches:create')
  async createBranch(
    @Body() body: CreateBranchRequestDto,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    return await this.createBranchUseCase.execute(body, {
      userId: principal.sub,
      membershipId: principal.membershipId,
    });
  }

  /*
   * Desactivar y reactivar una sucursal (HAG-142). Errores con `code`: 403
   * `PLAN_LIMIT_REACHED` (reactivar), 404 `BRANCH_NOT_FOUND`, 409 `LAST_ACTIVE_BRANCH`
   * (desactivar) / `BRANCH_STATUS_CONFLICT`.
   */

  @Post(':branchId/deactivate')
  @RequireCoreAccess('branches:update')
  @HttpCode(HttpStatus.OK)
  deactivateBranch(
    @Param() params: BranchIdParamsDto,
    @Body() body: BranchStatusChangeDto,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @ClientIp() ip: string | null,
    @Headers('user-agent') userAgent?: string,
  ) {
    return this.changeStatus('deactivate', params, body, principal, ip, userAgent);
  }

  @Post(':branchId/reactivate')
  @RequireCoreAccess('branches:update')
  @HttpCode(HttpStatus.OK)
  reactivateBranch(
    @Param() params: BranchIdParamsDto,
    @Body() body: BranchStatusChangeDto,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @ClientIp() ip: string | null,
    @Headers('user-agent') userAgent?: string,
  ) {
    return this.changeStatus('reactivate', params, body, principal, ip, userAgent);
  }

  private changeStatus(
    action: BranchStatusAction,
    params: BranchIdParamsDto,
    body: BranchStatusChangeDto,
    principal: AuthenticatedPrincipal,
    ip: string | null,
    userAgent: string | undefined,
  ) {
    return this.changeBranchStatusUseCase.execute(
      {
        action,
        branchId: params.branchId,
        reason: body.reason ?? null,
        actor: { userId: principal.sub, membershipId: principal.membershipId },
      },
      clientContext(ip, userAgent),
    );
  }
}
