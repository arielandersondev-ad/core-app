import type { AuditLogEntry } from '../../../../common/infrastructure/prisma-audit.writer.js';
import type { AuthAuditEvent } from '../../application/ports/auth-audit.log.js';

/** Versión del payload `metadata` de los eventos AUTH_*. */
export const AUTH_AUDIT_SCHEMA_VERSION = 1;

export function toAuditLogEntry(
  event: AuthAuditEvent,
  extraMetadata: Record<string, number> = {},
): AuditLogEntry {
  return {
    organizationId: event.organizationId ?? undefined,
    branchId: event.branchId ?? undefined,
    userId: event.userId ?? undefined,
    actorMembershipId: event.actorMembershipId ?? undefined,
    action: event.action,
    resource: event.resource,
    resourceId: event.resourceId ?? undefined,
    ipAddress: event.client.ipAddress ?? undefined,
    userAgent: event.client.userAgent ?? undefined,
    metadata: {
      schemaVersion: AUTH_AUDIT_SCHEMA_VERSION,
      audience: event.audience,
      ...(event.metadata ?? {}),
      ...extraMetadata,
    },
  };
}
