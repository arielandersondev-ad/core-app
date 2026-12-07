import type {
  ReplaceMembershipBranchesInput,
  ReplaceMembershipBranchesResult,
} from '../entities/membership-branches.js';

export abstract class MembershipBranchRepository {
  /**
   * En una transacción con los bloqueos de la organización: valida la membresía y las
   * sucursales, retira y crea los vínculos necesarios y lo audita.
   */
  abstract replaceMembershipBranches(
    input: ReplaceMembershipBranchesInput,
  ): Promise<ReplaceMembershipBranchesResult>;
}
