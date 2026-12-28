import {
  Body,
  Controller,
  Get,
  Header,
  StreamableFile,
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
import {
  ConvertQuotationDto,
  DraftDto,
  EditDraftDto,
  VersionDto,
} from './quotation.dto.js';
import { quotationNumber, renderQuotation } from './quotation-pdf.js';
import { QuotationService } from './quotation.service.js';

@Controller('quotations')
@UseGuards(DentistryJwtGuard, DentistryPermissionGuard, DentistryModuleGuard)
@RequireModule('services')
export class QuotationController {
  constructor(private readonly quotations: QuotationService) {}

  @Get()
  @RequirePermission('dentistry:quotations:read')
  list(@CurrentPrincipal() actor: DentistryPrincipal) {
    return this.quotations.list(actor.organizationId);
  }
  @Get(':id')
  @RequirePermission('dentistry:quotations:read')
  get(
    @CurrentPrincipal() actor: DentistryPrincipal,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.quotations.get(actor.organizationId, id);
  }

  @Get(':id/pdf')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermission('dentistry:quotations:read')
  async pdf(
    @CurrentPrincipal() actor: DentistryPrincipal,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const quote = await this.quotations.document(actor.organizationId, id);
    return new StreamableFile(renderQuotation(quote), {
      type: 'application/pdf',
      disposition: `attachment; filename="${quotationNumber(quote.number)}.pdf"`,
    });
  }

  @Post()
  @RequirePermission('dentistry:quotations:create')
  create(
    @CurrentPrincipal() actor: DentistryPrincipal,
    @Body() body: DraftDto,
  ) {
    return this.quotations.save(actor, body);
  }
  @Patch(':id')
  @RequirePermission('dentistry:quotations:update')
  edit(
    @CurrentPrincipal() actor: DentistryPrincipal,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: EditDraftDto,
  ) {
    return this.quotations.save(actor, body, {
      id,
      rowVersion: body.rowVersion,
    });
  }

  @Post(':id/convert')
  @RequireModule('treatments')
  @RequirePermission('dentistry:quotations:convert')
  convert(
    @CurrentPrincipal() actor: DentistryPrincipal,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ConvertQuotationDto,
  ) {
    return this.quotations.convert(actor, id, body);
  }

  @Post(':id/issue')
  @RequirePermission('dentistry:quotations:update')
  issue(
    @CurrentPrincipal() actor: DentistryPrincipal,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: VersionDto,
  ) {
    return this.quotations.transition(actor, id, body.rowVersion, 'ISSUED');
  }

  @Post(':id/reject')
  @RequirePermission('dentistry:quotations:cancel')
  reject(
    @CurrentPrincipal() actor: DentistryPrincipal,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: VersionDto,
  ) {
    return this.quotations.transition(actor, id, body.rowVersion, 'REJECTED');
  }

  @Post(':id/cancel')
  @RequirePermission('dentistry:quotations:cancel')
  cancel(
    @CurrentPrincipal() actor: DentistryPrincipal,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: VersionDto,
  ) {
    return this.quotations.transition(actor, id, body.rowVersion, 'CANCELED');
  }
}
