import { Module } from '@nestjs/common';
import { PrismaModule } from '../../common/infrastructure/prisma.module.js';
import { DentistryAuthModule } from '../auth/dentistry-auth.module.js';
import { OdontogramController } from './odontogram.controller.js';

@Module({
  imports: [PrismaModule, DentistryAuthModule],
  controllers: [OdontogramController],
})
export class OdontogramModule {}
