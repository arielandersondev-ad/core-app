import { Module } from '@nestjs/common';
import { PrismaModule } from '../../common/infrastructure/prisma.module.js';
import { DentistryAuthModule } from '../auth/dentistry-auth.module.js';
import { QuotationController } from './quotation.controller.js';
import { QuotationService } from './quotation.service.js';

@Module({
  imports: [PrismaModule, DentistryAuthModule],
  controllers: [QuotationController],
  providers: [QuotationService],
})
export class QuotationModule {}
