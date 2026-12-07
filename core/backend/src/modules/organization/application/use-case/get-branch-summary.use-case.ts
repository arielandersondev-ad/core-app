import { Injectable } from '@nestjs/common';
import { BranchRepository, type BranchSummary } from '../../domain/repositories/branch.repository.js';

/** Totales de sucursales de la plataforma para el panel de Core (HAG-143). */
@Injectable()
export class GetBranchSummaryUseCase {
  constructor(private readonly branches: BranchRepository) {}

  execute(): Promise<BranchSummary> {
    return this.branches.summarize();
  }
}
