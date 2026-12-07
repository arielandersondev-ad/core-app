import { Injectable } from '@nestjs/common';
import type { TreatmentWithBalance } from '../../domain/entities/treatment.entity.js';
import {
  TreatmentRepository,
  type TreatmentScope,
} from '../../domain/repositories/treatment.repository.js';
import { TreatmentAccess } from '../treatment-access.js';
import {
  assertValidBudget,
  normalizeText,
  normalizeTitle,
} from '../treatment-rules.js';

export type CreateTreatmentCommand = TreatmentScope & {
  title: string;
  estimatedSessions?: number | null;
  agreedPriceMinor?: number | null;
  currency?: string | null;
  diagnosisSummary?: string | null;
  notes?: string | null;
  actorMembershipId: string;
};

@Injectable()
export class CreateTreatmentUseCase {
  constructor(
    private readonly access: TreatmentAccess,
    private readonly treatments: TreatmentRepository,
  ) {}

  async execute(command: CreateTreatmentCommand): Promise<TreatmentWithBalance> {
    const scope: TreatmentScope = {
      organizationId: command.organizationId,
      patientId: command.patientId,
    };
    await this.access.assertPatient(scope);
    const title = normalizeTitle(command.title);

    const agreedPriceMinor = command.agreedPriceMinor ?? null;
    const currency = agreedPriceMinor === null ? null : (command.currency ?? null);
    // Una moneda suelta, sin presupuesto, se rechaza en vez de ignorarse.
    assertValidBudget({
      agreedPriceMinor,
      currency: command.currency ?? null,
    });

    return this.treatments.create({
      ...scope,
      title,
      // El profesional responsable es siempre la membresía de la sesión.
      practitionerMembershipId: command.actorMembershipId,
      estimatedSessions: command.estimatedSessions ?? null,
      agreedPriceMinor,
      currency,
      diagnosisSummary: normalizeText(command.diagnosisSummary),
      notes: normalizeText(command.notes),
      createdByMembershipId: command.actorMembershipId,
    });
  }
}
