import { Module } from '@nestjs/common';
import { PrismaModule } from '../../common/infrastructure/prisma.module.js';
import { DentistryAuthModule } from '../auth/dentistry-auth.module.js';
import { DentalServiceController } from './dental-service.controller.js';
import { DentalServiceRepository } from './dental-service.repository.js';

@Module({
  imports: [PrismaModule, DentistryAuthModule],
  controllers: [DentalServiceController],
  providers: [DentalServiceRepository],
})
export class DentalServiceModule {}
