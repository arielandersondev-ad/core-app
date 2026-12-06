import type { Branch, CreateBranch } from '../entities/branch.entity.js';
import type { ChangeBranchStatusInput, ChangeBranchStatusResult } from '../entities/branch-status.js';

/** Quién crea la sucursal, para la auditoría. */
export type BranchCreationActor = {
  userId: string;
  membershipId: string;
};

/** Sucursales no eliminadas de organizaciones no eliminadas. */
export type BranchSummary = {
  total: number;
  active: number;
};

export abstract class BranchRepository {
  abstract summarize(): Promise<BranchSummary>;
  abstract listByOrganization(organizationId: string): Promise<Branch[]>;
  /**
   * Crea la sucursal en una organización existente y activa, respetando el cupo del plan
   * y la unicidad del código, y la audita en la misma transacción.
   */
  abstract createInOrganization(
    branch: CreateBranch & { organizationId: string },
    actor: BranchCreationActor,
  ): Promise<Branch>;
  /**
   * Desactiva o reactiva la sucursal con el bloqueo de sucursales de la organización:
   * no deja a la organización sin sucursales activas, la reactivación respeta el cupo del
   * plan y el cambio se audita en la misma transacción.
   */
  abstract changeStatus(input: ChangeBranchStatusInput): Promise<ChangeBranchStatusResult>;
}
