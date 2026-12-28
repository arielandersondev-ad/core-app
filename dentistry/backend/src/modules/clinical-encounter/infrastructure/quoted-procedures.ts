import {
  ConflictException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { TransactionContext } from '../../../common/infrastructure/prisma-tx.js';
import { lockTreatmentBalance } from '../../treatment/infrastructure/treatment-lock.js';
import { ClinicalErrors } from '../application/clinical-encounter.errors.js';
import type {
  EncounterScope,
  ProcedureCreateData,
} from '../domain/repositories/clinical-encounter.repository.js';

// La atención ya está bloqueada por versión. Un paso cotizado solo puede
// consumirse una vez, incluso desde dos atenciones distintas.
export async function reserveQuotedSteps(
  tx: TransactionContext,
  scope: EncounterScope,
  treatmentId: string | null,
  procedures: ProcedureCreateData[],
  actor: string,
) {
  const ids = procedures.flatMap((row) =>
    row.treatmentProcedureId ? [row.treatmentProcedureId] : [],
  );
  if (!ids.length) return;
  const { TreatmentProcedure, Treatment, QuotationItem } = tx.orm.dentistry;
  const rows = await TreatmentProcedure.where(scope)
    .where((row) => row.id.in(ids))
    .all();
  if (rows.length !== new Set(ids).size)
    throw ClinicalErrors.treatmentProcedureNotFound();
  const itemIds = rows.flatMap((row) =>
    row.quotationItemId ? [row.quotationItemId] : [],
  );
  if (!itemIds.length) return;
  if (!treatmentId) throw ClinicalErrors.treatmentProcedureMismatch();
  await lockTreatmentBalance(tx, treatmentId);
  const treatment = await Treatment.first({ ...scope, id: treatmentId });
  if (
    !treatment?.quotationId ||
    !['PROPOSED', 'ACCEPTED', 'IN_PROGRESS', 'ON_HOLD'].includes(
      treatment.status,
    )
  ) {
    throw ClinicalErrors.treatmentProcedureMismatch();
  }
  const items = await QuotationItem.where({
    organizationId: scope.organizationId,
    quotationId: treatment.quotationId,
  })
    .where((item) => item.id.in(itemIds))
    .select('id', 'serviceId')
    .all();
  for (const row of rows) {
    if (!row.quotationItemId) continue;
    const linked = procedures.filter((p) => p.treatmentProcedureId === row.id);
    const [draft] = linked;
    const item = items.find((i) => i.id === row.quotationItemId);
    if (row.treatmentId !== treatmentId || !item)
      throw ClinicalErrors.treatmentProcedureMismatch();
    if (
      linked.length !== 1 ||
      draft.targetType !== row.targetType ||
      (draft.toothNumber ?? null) !== row.toothNumber ||
      (draft.targetDescription ?? null) !== row.targetDescription ||
      (draft.serviceId && draft.serviceId !== item.serviceId)
    ) {
      throw new UnprocessableEntityException(
        'Registra el paso una sola vez con el objetivo y el servicio planificados.',
      );
    }
    const updated = await TreatmentProcedure.where({
      ...scope,
      id: row.id,
      rowVersion: row.rowVersion,
      status: 'PLANNED',
    }).update({
      status: 'IN_PROGRESS',
      rowVersion: row.rowVersion + 1,
      updatedByMembershipId: actor,
    });
    if (!updated)
      throw new ConflictException(
        'El paso ya no está pendiente. Actualiza el plan.',
      );
  }
}

export async function syncQuotedSteps(
  tx: TransactionContext,
  scope: EncounterScope,
  clinicalEncounterId: string,
  status: 'COMPLETED' | 'PLANNED',
  actor: string,
) {
  const { ClinicalEncounterProcedure, TreatmentProcedure } = tx.orm.dentistry;
  const records = await ClinicalEncounterProcedure.where({
    ...scope,
    clinicalEncounterId,
    status: 'RECORDED',
  })
    .select('treatmentProcedureId')
    .all();
  const ids = records.flatMap((row) =>
    row.treatmentProcedureId ? [row.treatmentProcedureId] : [],
  );
  if (!ids.length) return;
  const steps = await TreatmentProcedure.where(scope)
    .where((row) => row.id.in(ids))
    .all();
  for (const step of steps) {
    if (!step.quotationItemId) continue;
    const updated = await TreatmentProcedure.where({
      ...scope,
      id: step.id,
      rowVersion: step.rowVersion,
    }).update({
      status,
      rowVersion: step.rowVersion + 1,
      updatedByMembershipId: actor,
    });
    if (!updated)
      throw new ConflictException('El plan cambió. Actualiza la atención.');
  }
}
