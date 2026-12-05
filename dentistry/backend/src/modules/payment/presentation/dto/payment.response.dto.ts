import type {
  AccountMovement,
  Payment,
  PaymentMethod,
  PaymentStatus,
  TreatmentAccount,
} from '../../domain/entities/payment.entity.js';
import type { MemberRef } from '../../../practitioner/domain/member.js';

/** membershipId → nombre visible, resuelto en lote por el controlador. */
export type MemberNames = ReadonlyMap<string, string>;

function memberRef(membershipId: string, names: MemberNames): MemberRef {
  return { membershipId, displayName: names.get(membershipId) ?? null };
}

/** Ids de autor que hay que resolver para responder estos pagos. */
export function paymentAuthorIds(payments: readonly Payment[]): string[] {
  const ids = new Set<string>();
  for (const payment of payments) {
    ids.add(payment.receivedByMembershipId);
    if (payment.voidedByMembershipId) ids.add(payment.voidedByMembershipId);
  }
  return [...ids];
}

export class PaymentResponseDto {
  id: string;
  branchId: string;
  patientId: string;
  treatmentId: string | null;
  appointmentId: string | null;
  clinicalEncounterId: string | null;
  amountMinor: number;
  currency: string;
  paymentMethod: PaymentMethod;
  status: PaymentStatus;
  reference: string | null;
  notes: string | null;
  paidAt: string;
  receivedByMembershipId: string;
  /** Quien registró el cobro (siempre el usuario del token). */
  receivedBy: MemberRef;
  voidedAt: string | null;
  voidedByMembershipId: string | null;
  /** Quien anuló el pago; `null` si sigue vigente. */
  voidedBy: MemberRef | null;
  voidReason: string | null;
  createdAt: string;

  static fromEntity(payment: Payment, names: MemberNames): PaymentResponseDto {
    return {
      id: payment.id,
      branchId: payment.branchId,
      patientId: payment.patientId,
      treatmentId: payment.treatmentId,
      appointmentId: payment.appointmentId,
      clinicalEncounterId: payment.clinicalEncounterId,
      amountMinor: payment.amountMinor,
      currency: payment.currency,
      paymentMethod: payment.paymentMethod,
      status: payment.status,
      reference: payment.reference,
      notes: payment.notes,
      paidAt: payment.paidAt.toISOString(),
      receivedByMembershipId: payment.receivedByMembershipId,
      receivedBy: memberRef(payment.receivedByMembershipId, names),
      voidedAt: payment.voidedAt?.toISOString() ?? null,
      voidedByMembershipId: payment.voidedByMembershipId,
      voidedBy: payment.voidedByMembershipId
        ? memberRef(payment.voidedByMembershipId, names)
        : null,
      voidReason: payment.voidReason,
      createdAt: payment.createdAt.toISOString(),
    };
  }
}

export class AccountMovementResponseDto extends PaymentResponseDto {
  /** Saldo tras este pago; `null` si está anulado o no hay presupuesto. */
  runningBalanceMinor: number | null;

  static fromMovement(
    movement: AccountMovement,
    names: MemberNames,
  ): AccountMovementResponseDto {
    return {
      ...PaymentResponseDto.fromEntity(movement.payment, names),
      runningBalanceMinor: movement.runningBalanceMinor,
    };
  }
}

export class TreatmentAccountResponseDto {
  treatment: {
    id: string;
    title: string | null;
    status: string;
    agreedPriceMinor: number | null;
    currency: string | null;
  };
  /** Dinero recibido (pagos COMPLETED). */
  paidMinor: number;
  /** Presupuesto − recibido; `null` si el tratamiento no tiene presupuesto. */
  balanceMinor: number | null;
  movements: AccountMovementResponseDto[];

  static fromAccount(
    account: TreatmentAccount,
    names: MemberNames,
  ): TreatmentAccountResponseDto {
    const { treatment } = account;
    return {
      treatment: {
        id: treatment.id,
        title: treatment.title,
        status: treatment.status,
        agreedPriceMinor: treatment.agreedPriceMinor,
        currency: treatment.currency,
      },
      paidMinor: treatment.paidMinor,
      balanceMinor: account.balanceMinor,
      movements: account.movements.map((movement) =>
        AccountMovementResponseDto.fromMovement(movement, names),
      ),
    };
  }
}
