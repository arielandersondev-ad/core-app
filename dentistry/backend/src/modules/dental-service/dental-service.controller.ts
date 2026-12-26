import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import type { DentistryPrincipal } from '../auth/application/contracts/dentistry-principal.js';
import { CurrentPrincipal } from '../auth/presentation/http/decorators/current-principal.decorator.js';
import { RequireModule } from '../auth/presentation/http/decorators/require-module.decorator.js';
import { RequirePermission } from '../auth/presentation/http/decorators/require-permission.decorator.js';
import { DentistryJwtGuard } from '../auth/presentation/http/guards/dentistry-jwt.guard.js';
import { DentistryModuleGuard } from '../auth/presentation/http/guards/dentistry-module.guard.js';
import { DentistryPermissionGuard } from '../auth/presentation/http/guards/dentistry-permission.guard.js';
import { DentalServiceRepository } from './dental-service.repository.js';
import { CreateServiceDto, UpdateServiceDto } from './dental-service.dto.js';

@Controller('services')
@UseGuards(DentistryJwtGuard, DentistryPermissionGuard, DentistryModuleGuard)
@RequireModule('services')
export class DentalServiceController {
  constructor(private readonly catalog: DentalServiceRepository) {}

  @Get()
  @RequirePermission('dentistry:services:read')
  list(@CurrentPrincipal() actor: DentistryPrincipal) {
    return this.catalog.list(actor.organizationId);
  }

  @Get(':id')
  @RequirePermission('dentistry:services:read')
  get(
    @CurrentPrincipal() actor: DentistryPrincipal,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.catalog.get(actor.organizationId, id);
  }

  @Post()
  @RequirePermission('dentistry:services:create')
  create(
    @CurrentPrincipal() actor: DentistryPrincipal,
    @Body() dto: CreateServiceDto,
  ) {
    return this.catalog.save(actor, dto);
  }

  @Patch(':id')
  @RequirePermission('dentistry:services:update')
  update(
    @CurrentPrincipal() actor: DentistryPrincipal,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateServiceDto,
  ) {
    return this.catalog.save(actor, dto, id);
  }
}
