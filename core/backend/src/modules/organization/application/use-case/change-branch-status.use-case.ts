import { Injectable } from '@nestjs/common';
import type { AuthClientContext } from '../../../auth/application/ports/auth-audit.log.js';
import { BranchRepository } from '../../domain/repositories/branch.repository.js';
import type {
  BranchStatusAction,
  ChangeBranchStatusResult,
} from '../../domain/entities/branch-status.js';

export type ChangeBranchStatusRequest = {
  action: BranchStatusAction;
  branchId: string;
  reason?: string | null;
  actor: { userId: string; membershipId: string };
};

/**
 * Desactiva o reactiva una sucursal desde Core (HAG-142). Una sucursal inactiva deja de
 * entrar en el login de Core y en la elección de sucursal de Dentistry.
 * Errores con `code`: 403 `PLAN_LIMIT_REACHED` (reactivar), 404 `BRANCH_NOT_FOUND`,
 * 409 `LAST_ACTIVE_BRANCH` (desactivar) / `BRANCH_STATUS_CONFLICT`.
 */
@Injectable()
export class ChangeBranchStatusUseCase {
  constructor(private readonly branches: BranchRepository) {}

  execute(
    request: ChangeBranchStatusRequest,
    client: AuthClientContext = { ipAddress: null, userAgent: null },
  ): Promise<ChangeBranchStatusResult> {
    return this.branches.changeStatus({
      action: request.action,
      branchId: request.branchId,
      reason: request.reason ?? null,
      actor: request.actor,
      client,
    });
  }
}
