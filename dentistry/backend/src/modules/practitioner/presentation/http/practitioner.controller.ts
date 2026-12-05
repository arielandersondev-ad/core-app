import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import type { DentistryPrincipal } from '../../../auth/application/contracts/dentistry-principal.js';
import { CurrentPrincipal } from '../../../auth/presentation/http/decorators/current-principal.decorator.js';
import { RequirePermission } from '../../../auth/presentation/http/decorators/require-permission.decorator.js';
import { DentistryJwtGuard } from '../../../auth/presentation/http/guards/dentistry-jwt.guard.js';
import { DentistryPermissionGuard } from '../../../auth/presentation/http/guards/dentistry-permission.guard.js';
import { RequireModule } from '../../../auth/presentation/http/decorators/require-module.decorator.js';
import { DentistryModuleGuard } from '../../../auth/presentation/http/guards/dentistry-module.guard.js';
import { ListPractitionersUseCase } from '../../application/use-case/list-practitioners.use-case.js';
import { ListPractitionersQueryDto } from '../dto/list-practitioners.query.dto.js';

// Mismos guards y módulo que /appointments: el directorio existe para agendar citas.
@Controller('practitioners')
@UseGuards(DentistryJwtGuard, DentistryPermissionGuard, DentistryModuleGuard)
@RequireModule('appointments')
export class PractitionerController {
  constructor(private readonly listPractitioners: ListPractitionersUseCase) {}

  @Get()
  @RequirePermission('dentistry:appointments:read')
  async list(
    @CurrentPrincipal() principal: DentistryPrincipal,
    @Query() query: ListPractitionersQueryDto,
  ) {
    return this.listPractitioners.execute({
      organizationId: principal.organizationId,
      authorizedBranchIds: principal.branchIds,
      branchId: query.branchId,
    });
  }
}
