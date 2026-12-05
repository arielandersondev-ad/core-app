import { Module } from '@nestjs/common';
import { DentistryAuthModule } from '../auth/dentistry-auth.module.js';
import { ListMyBranchesUseCase } from './application/use-case/list-my-branches.use-case.js';
import { BranchDirectory } from './domain/repositories/branch.directory.js';
import { PrismaBranchDirectory } from './infrastructure/prisma-branch.directory.js';
import { BranchController } from './presentation/http/branch.controller.js';

@Module({
  imports: [DentistryAuthModule],
  controllers: [BranchController],
  providers: [{ provide: BranchDirectory, useClass: PrismaBranchDirectory }, ListMyBranchesUseCase],
})
export class BranchModule {}
