import { Controller, Get, UseGuards } from '@nestjs/common';
import type { DentistryPrincipal } from '../../../auth/application/contracts/dentistry-principal.js';
import { CurrentPrincipal } from '../../../auth/presentation/http/decorators/current-principal.decorator.js';
import { RequirePermission } from '../../../auth/presentation/http/decorators/require-permission.decorator.js';
import { DentistryJwtGuard } from '../../../auth/presentation/http/guards/dentistry-jwt.guard.js';
import { DentistryPermissionGuard } from '../../../auth/presentation/http/guards/dentistry-permission.guard.js';
import { ListMyBranchesUseCase } from '../../application/use-case/list-my-branches.use-case.js';
import { BRANCH_SWITCH_PERMISSION } from '../../domain/branch.js';

/**
 * Sucursales asignadas a quien puede cambiar de sucursal ("Mi clínica"). El cambio en sí
 * lo hace Core (`POST /auth/dentistry/switch-branch`), que es quien emite el token.
 * Sin módulo del plan: elegir sucursal no es una función contratada.
 */
@Controller('branches')
@UseGuards(DentistryJwtGuard, DentistryPermissionGuard)
export class BranchController {
  constructor(private readonly listMyBranches: ListMyBranchesUseCase) {}

  @Get()
  @RequirePermission(BRANCH_SWITCH_PERMISSION)
  async list(@CurrentPrincipal() principal: DentistryPrincipal) {
    return this.listMyBranches.execute({
      organizationId: principal.organizationId,
      membershipId: principal.membershipId,
      tokenBranchIds: principal.branchIds,
    });
  }
}
