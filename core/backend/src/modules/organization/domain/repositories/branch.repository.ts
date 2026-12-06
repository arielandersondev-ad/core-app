import type { Branch, CreateBranch } from '../entities/branch.entity.js';

/** Quién crea la sucursal, para la auditoría. */
export type BranchCreationActor = {
  userId: string;
  membershipId: string;
};

export abstract class BranchRepository {
  abstract listByOrganization(organizationId: string): Promise<Branch[]>;
  /**
   * Crea la sucursal en una organización existente y activa, respetando el cupo del plan
   * y la unicidad del código, y la audita en la misma transacción.
   */
  abstract createInOrganization(
    branch: CreateBranch & { organizationId: string },
    actor: BranchCreationActor,
  ): Promise<Branch>;
}
