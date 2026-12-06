import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { CreateBranchUseCase } from '../../application/use-case/create-branch.use-case.js';
import { CreateBranchRequestDto } from '../dto/create-branch-request.dto.js';
import { JwtAuthGuard } from '../../../auth/presentation/http/guards/jwt-auth.guard.js';
import { CoreAccessGuard } from '../../../auth/presentation/http/guards/core-access.guard.js';
import { RequireCoreAccess } from '../../../auth/presentation/http/decorators/require-core-access.decorator.js';
import { CurrentPrincipal } from '../../../auth/presentation/http/decorators/current-principal.decorator.js';
import type { AuthenticatedPrincipal } from '../../../auth/application/contracts/authenticated-principal.js';

@Controller('branches')
@UseGuards(JwtAuthGuard, CoreAccessGuard)
export class BranchController {
  constructor(private readonly createBranchUseCase: CreateBranchUseCase) {}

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
}
