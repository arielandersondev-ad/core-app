import type { TransactionContext } from '../../../common/infrastructure/prisma-tx.js';
import { db } from '../../../prisma/db.js';
import { readEntitlementLimit } from '../domain/entitlements.js';
import type { JsonValue } from '../domain/entities/plan.entity.js';
import { PlanLimitReachedException } from '../domain/plan-limit-reached.exception.js';

const CURRENT_STATUSES = new Set(['ACTIVE', 'TRIALING']);

export type OrganizationQuotaKey = 'members' | 'branches';

/**
 * Most restrictive quota among the organization's current plan assignments.
 * Null when no current assignment defines the limit (unlimited).
 */
export async function findOrganizationLimit(
  tx: TransactionContext,
  organizationId: string,
  key: OrganizationQuotaKey,
  now: Date = new Date(),
): Promise<number | null> {
  const assignments = await tx.orm.core.OrganizationPlanAssignment.where({
    organizationId,
  }).all();
  let limit: number | null = null;
  for (const assignment of assignments) {
    if (
      !CURRENT_STATUSES.has(assignment.status) ||
      assignment.startsAt > now ||
      assignment.endsAt <= now
    ) {
      continue;
    }
    const value = readEntitlementLimit(
      assignment.entitlementsSnapshot as JsonValue,
      key,
    );
    if (value !== null && (limit === null || value < limit)) limit = value;
  }
  return limit;
}

/**
 * Bloqueo transaccional por organización y cupo (HAG-128). Se libera al terminar la
 * transacción. Sin él, dos altas simultáneas leerían el mismo conteo y ambas pasarían.
 */
export async function lockOrganizationQuota(
  tx: TransactionContext,
  organizationId: string,
  key: OrganizationQuotaKey,
): Promise<void> {
  const lockKey = `core:organization-quota:${key}:${organizationId}`;
  await tx.execute(
    db.raw.sql`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))::text AS locked`
      .returnsRow({ locked: 'pg/text@1' })
      .build(),
  );
}

/**
 * Throws PlanLimitReachedException when adding one more item exceeds the quota.
 * Debe llamarse dentro de la transacción que inserta, antes del INSERT: con límite, toma
 * el bloqueo de la organización antes de contar, de modo que el conteo y la inserción
 * quedan serializados frente a otras altas del mismo recurso.
 */
export async function assertOrganizationQuota(
  tx: TransactionContext,
  organizationId: string,
  key: OrganizationQuotaKey,
  countCurrent: () => Promise<number>,
): Promise<void> {
  const limit = await findOrganizationLimit(tx, organizationId, key);
  if (limit === null) return;
  await lockOrganizationQuota(tx, organizationId, key);
  if ((await countCurrent()) >= limit) {
    throw new PlanLimitReachedException(key, limit);
  }
}
