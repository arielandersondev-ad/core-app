import { Module } from '@nestjs/common';
import { DentistryAuthModule } from '../auth/dentistry-auth.module.js';
import { ListPractitionersUseCase } from './application/use-case/list-practitioners.use-case.js';
import { PractitionerDirectory } from './domain/repositories/practitioner.directory.js';
import { PrismaPractitionerDirectory } from './infrastructure/prisma-practitioner.directory.js';
import { PractitionerController } from './presentation/http/practitioner.controller.js';

@Module({
  imports: [DentistryAuthModule],
  controllers: [PractitionerController],
  providers: [
    { provide: PractitionerDirectory, useClass: PrismaPractitionerDirectory },
    ListPractitionersUseCase,
  ],
  exports: [PractitionerDirectory],
})
export class PractitionerModule {}
