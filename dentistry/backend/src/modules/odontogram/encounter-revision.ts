import { randomUUID } from 'node:crypto';
import { writeAuditLog } from '../../common/infrastructure/prisma-audit.writer.js';
import type { TransactionContext } from '../../common/infrastructure/prisma-tx.js';
import { civilDateIn } from '../../common/time/zoned-time.js';
import { db } from '../../prisma/db.js';
import type { EncounterScope } from '../clinical-encounter/domain/repositories/clinical-encounter.repository.js';
import type { ClinicalEncounterRow } from '../clinical-encounter/infrastructure/clinical-encounter.mapper.js';

type State = Record<string, { finding: string; intervention: string }>;
type Action = {
  id: string;
  toothNumber: string | null;
  surfaces: unknown;
  finding: string | null;
  intervention: string | null;
};

export async function lockOdontogram(tx: TransactionContext, scope: EncounterScope) {
  const lockKey = `dentistry:odontogram:${scope.organizationId}:${scope.patientId}`;
  await tx.execute(db.raw.sql`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))::text AS locked`
    .returnsRow({ locked: 'pg/text@1' }).build());
}

export function applyProcedures(previous: State, procedures: Action[]) {
  const state = { ...previous };
  const procedureIds: string[] = [];
  for (const row of procedures) {
    if (!row.toothNumber || !Array.isArray(row.surfaces) || !row.surfaces.length) continue;
    if (!row.finding && !row.intervention) continue;
    procedureIds.push(row.id);
    for (const surface of row.surfaces) {
      const key = row.toothNumber + '/' + surface;
      state[key] = {
        finding: row.finding || state[key]?.finding || '',
        intervention: row.intervention || state[key]?.intervention || '',
      };
    }
  }
  return { state, procedureIds };
}

export async function recordEncounterRevision(
  tx: TransactionContext,
  encounter: ClinicalEncounterRow,
  userId: string,
) {
  const { organizationId, patientId, branchId, completedByMembershipId } = encounter;
  if (encounter.status !== 'COMPLETED' || !completedByMembershipId) return;
  const scope = { organizationId, patientId };
  const procedures = await tx.orm.dentistry.ClinicalEncounterProcedure.where({
    ...scope, clinicalEncounterId: encounter.id, status: 'RECORDED', targetType: 'TOOTH',
  }).orderBy([(row) => row.createdAt.asc(), (row) => row.id.asc()]).all();
  if (!procedures.some((row) => Array.isArray(row.surfaces) && row.surfaces.length && (row.finding || row.intervention))) return;

  await lockOdontogram(tx, scope);
  const revisions = tx.orm.dentistry.OdontogramRevision;
  const latest = await revisions.where(scope).orderBy([(row) => row.revisionNumber.desc()]).first();
  const branch = await tx.orm.core.Branch.first({ organizationId, id: branchId });
  if (!branch) throw new Error('No se encontró la sucursal de la atención.');
  const clinicalDate = new Date(civilDateIn(encounter.startedAt, branch.timezone) + 'T00:00:00Z');
  // Una atención retrospectiva queda en la ficha de la pieza sin alterar una evolución posterior.
  if (latest && latest.clinicalDate > clinicalDate) return;
  const { state, procedureIds } = applyProcedures((latest?.state ?? {}) as State, procedures);
  const revision = await revisions.create({
    ...scope,
    operationId: randomUUID(),
    authorMembershipId: completedByMembershipId,
    clinicalEncounterId: encounter.id,
    revisionNumber: (latest?.revisionNumber ?? 0) + 1,
    clinicalDate,
    templateVersion: '1.3.0',
    state,
    procedureIds,
  });
  await writeAuditLog(tx, {
    organizationId, branchId, userId, actorMembershipId: completedByMembershipId,
    action: 'CREATE', resource: 'OdontogramRevision', resourceId: revision.id,
    metadata: { patientId, revisionNumber: revision.revisionNumber, clinicalEncounterId: encounter.id },
  });
}
