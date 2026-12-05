import type { AssignedBranch } from '../branch.js';

/**
 * Sucursales de Core (por id, sin FK cruzadas) asignadas a una membresía, con los
 * mismos filtros que Core al emitir el token: asignación vigente y sucursal activa de
 * la organización. El orden es el de Core: la asignación más antigua primero.
 */
export abstract class BranchDirectory {
  abstract assignedTo(organizationId: string, membershipId: string): Promise<AssignedBranch[]>;
}
