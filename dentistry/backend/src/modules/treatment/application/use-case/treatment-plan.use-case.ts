import { BadRequestException, Injectable } from '@nestjs/common';
import { toCreateData } from '../../../clinical-encounter/application/use-case/add-clinical-encounter-procedures.use-case.js';
import {
  TreatmentRepository,
  type TreatmentScope,
} from '../../domain/repositories/treatment.repository.js';
import type { PlanStep } from '../../domain/treatment-plan.js';
import { TreatmentAccess } from '../treatment-access.js';

@Injectable()
export class TreatmentPlanUseCase {
  constructor(
    private readonly access: TreatmentAccess,
    private readonly treatments: TreatmentRepository,
  ) {}

  async list(scope: TreatmentScope, treatmentId: string) {
    await this.access.assertPatient(scope);
    return this.treatments.plan(scope, treatmentId);
  }

  async add(
    scope: TreatmentScope,
    treatmentId: string,
    actorMembershipId: string,
    input: Omit<PlanStep, 'toothNumber' | 'targetDescription'> & {
      toothNumber?: string;
      targetDescription?: string;
    },
  ) {
    await this.access.assertPatient(scope);
    const { targetType, toothNumber, targetDescription, description } =
      toCreateData(input);
    const needsDetail = targetType === 'REGION' || targetType === 'OTHER';
    if (needsDetail && !targetDescription) {
      throw new BadRequestException(
        'Indica la región o el objetivo del procedimiento.',
      );
    }
    return this.treatments.plan(scope, treatmentId, {
      kind: 'add',
      actorMembershipId,
      step: {
        id: input.id,
        quotationItemId: input.quotationItemId,
        targetType,
        toothNumber,
        targetDescription: needsDetail ? targetDescription : null,
        description,
      },
    });
  }

  async cancel(
    scope: TreatmentScope,
    treatmentId: string,
    actorMembershipId: string,
    id: string,
  ) {
    await this.access.assertPatient(scope);
    return this.treatments.plan(scope, treatmentId, {
      kind: 'cancel',
      actorMembershipId,
      id,
    });
  }
}
