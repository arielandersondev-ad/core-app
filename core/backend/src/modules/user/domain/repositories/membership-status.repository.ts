import type {
  ChangeMembershipStatusInput,
  ChangeMembershipStatusResult,
} from '../entities/membership-status.js';

export abstract class MembershipStatusRepository {
  /**
   * En una transacción con el bloqueo de la organización: valida el estado y la regla del
   * último propietario, aplica el cambio, revoca las sesiones si corresponde y lo audita.
   */
  abstract changeMembershipStatus(
    input: ChangeMembershipStatusInput,
  ): Promise<ChangeMembershipStatusResult>;
}
