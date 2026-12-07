import { Injectable } from '@nestjs/common';
import type { PaginatedResult } from '../../../../common/pagination/pagination.js';
import type {
  Payment,
  PaymentProposal,
  TreatmentAccount,
} from '../../domain/entities/payment.entity.js';
import {
  PaymentRepository,
  type FindPaymentsFilters,
  type PaymentScope,
} from '../../domain/repositories/payment.repository.js';
import { PaymentAccess } from '../payment-access.js';
import { buildAccount, buildPaymentProposal } from '../payment-rules.js';
import { PaymentErrors } from '../payment.errors.js';

@Injectable()
export class ListPaymentsUseCase {
  constructor(
    private readonly access: PaymentAccess,
    private readonly payments: PaymentRepository,
  ) {}

  async execute(filters: FindPaymentsFilters): Promise<PaginatedResult<Payment>> {
    await this.access.assertPatient(filters);
    return this.payments.findPage(filters);
  }
}

@Injectable()
export class GetPaymentUseCase {
  constructor(
    private readonly access: PaymentAccess,
    private readonly payments: PaymentRepository,
  ) {}

  async execute(
    scope: PaymentScope,
    paymentId: string,
    authorizedBranchIds: string[],
  ): Promise<Payment> {
    await this.access.assertPatient(scope);
    const payment = await this.payments.findById(scope, paymentId);
    if (!payment) throw PaymentErrors.paymentNotFound();
    if (!authorizedBranchIds.includes(payment.branchId)) {
      throw PaymentErrors.branchForbidden();
    }
    return payment;
  }
}

/** Pago vigente (COMPLETED) de una atención; 404 si la atención aún no tiene abono. */
@Injectable()
export class GetEncounterPaymentUseCase {
  constructor(
    private readonly access: PaymentAccess,
    private readonly payments: PaymentRepository,
  ) {}

  async execute(
    scope: PaymentScope,
    encounterId: string,
    authorizedBranchIds: string[],
  ): Promise<Payment> {
    await this.access.assertPatient(scope);
    const payment = await this.payments.findActiveByEncounter(scope, encounterId);
    if (!payment) throw PaymentErrors.paymentNotFound();
    if (!authorizedBranchIds.includes(payment.branchId)) {
      throw PaymentErrors.branchForbidden();
    }
    return payment;
  }
}

/**
 * Estado de cuenta del tratamiento. El presupuesto, lo cobrado, el saldo y el
 * saldo acumulado de cada movimiento se calculan con TODOS los pagos: la deuda
 * del tratamiento es una sola sea cual sea la sucursal que cobró, y es la misma
 * que valida el registro de un pago (no se debe mostrar un saldo que invite a
 * cobrar de más). Solo el detalle de movimientos se limita a las sucursales
 * autorizadas, igual que `GET payments`.
 */
@Injectable()
export class GetTreatmentAccountUseCase {
  constructor(
    private readonly access: PaymentAccess,
    private readonly payments: PaymentRepository,
  ) {}

  async execute(
    scope: PaymentScope,
    treatmentId: string,
    authorizedBranchIds: readonly string[],
  ): Promise<TreatmentAccount> {
    await this.access.assertPatient(scope);
    const account = await this.payments.findAccount(scope, treatmentId);
    if (!account) throw PaymentErrors.treatmentNotFound();
    const full = buildAccount(account.treatment, account.payments);
    return {
      ...full,
      movements: full.movements.filter((movement) =>
        authorizedBranchIds.includes(movement.payment.branchId),
      ),
    };
  }
}

/** Propuesta de cobro de una atención: lo realizado, acotado al saldo del tratamiento. */
@Injectable()
export class GetEncounterPaymentProposalUseCase {
  constructor(
    private readonly access: PaymentAccess,
    private readonly payments: PaymentRepository,
  ) {}

  async execute(
    scope: PaymentScope,
    encounterId: string,
    authorizedBranchIds: string[],
  ): Promise<PaymentProposal> {
    await this.access.assertPatient(scope);
    const billing = await this.payments.findEncounterBilling(scope, encounterId);
    if (!billing) throw PaymentErrors.encounterNotFound();
    if (!authorizedBranchIds.includes(billing.encounter.branchId)) {
      throw PaymentErrors.branchForbidden();
    }
    return buildPaymentProposal(billing);
  }
}
