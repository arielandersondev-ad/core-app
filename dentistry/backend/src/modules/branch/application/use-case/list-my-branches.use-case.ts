import { Injectable } from '@nestjs/common';
import type { MyBranches } from '../../domain/branch.js';
import { BranchDirectory } from '../../domain/repositories/branch.directory.js';

export type ListMyBranchesQuery = {
  organizationId: string;
  membershipId: string;
  /** Sucursales del token: desde HAG-103 es una sola, la activa. */
  tokenBranchIds: readonly string[];
};

@Injectable()
export class ListMyBranchesUseCase {
  constructor(private readonly directory: BranchDirectory) {}

  async execute(query: ListMyBranchesQuery): Promise<MyBranches> {
    const branches = await this.directory.assignedTo(query.organizationId, query.membershipId);
    const tokenBranch = query.tokenBranchIds[0] ?? null;
    // Si la sucursal del token dejó de estar asignada, no se marca ninguna como activa.
    const activeBranchId = branches.some((branch) => branch.id === tokenBranch) ? tokenBranch : null;
    return {
      activeBranchId,
      branches: branches.map((branch) => ({ ...branch, isActive: branch.id === activeBranchId })),
    };
  }
}
