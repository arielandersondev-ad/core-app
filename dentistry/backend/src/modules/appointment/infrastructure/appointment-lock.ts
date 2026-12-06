import type { TransactionContext } from '../../../common/infrastructure/prisma-tx.js';
import { db } from '../../../prisma/db.js';

/**
 * Serializa, hasta el final de la transacción, las escrituras que ocupan la
 * agenda de un profesional. Sin el bloqueo, dos creaciones simultáneas leerían
 * la misma agenda libre y ambas insertarían citas solapadas.
 */
export async function lockPractitionerSchedule(
  tx: Pick<TransactionContext, 'execute'>,
  organizationId: string,
  practitionerMembershipId: string,
): Promise<void> {
  const lockKey = `dentistry:appointment-schedule:${organizationId}:${practitionerMembershipId}`;
  await tx.execute(
    db.raw.sql`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))::text AS locked`
      .returnsRow({ locked: 'pg/text@1' })
      .build(),
  );
}
