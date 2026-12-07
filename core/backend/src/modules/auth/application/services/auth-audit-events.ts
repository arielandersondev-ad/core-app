import { createHash } from 'node:crypto';
import type { LoggerService } from '@nestjs/common';
import type { UserAuthRecord } from '../../../user/domain/entities/user.entity.js';
import type { TokenAudience } from '../contracts/token-audience.js';
import {
  AUTH_AUDIT_ACTIONS,
  type AuthAuditEvent,
  type AuthAuditLog,
  type AuthClientContext,
  type LoginFailureReason,
} from '../ports/auth-audit.log.js';

const NO_CLIENT: AuthClientContext = { ipAddress: null, userAgent: null };

/**
 * Huella del correo intentado: permite agrupar intentos contra la misma cuenta sin
 * guardar el correo en claro (en un login fallido puede contener datos tecleados por
 * error, incluso una contraseña). No es reversible sin adivinar el correo.
 */
export function emailFingerprint(email: string): string {
  return createHash('sha256').update(email.trim().toLowerCase()).digest('hex').slice(0, 32);
}

export function loginSucceededEvent(
  record: UserAuthRecord,
  audience: TokenAudience,
  sessionId: string,
  activeBranchId: string | null,
  client: AuthClientContext = NO_CLIENT,
): AuthAuditEvent {
  return {
    action: AUTH_AUDIT_ACTIONS.loginSucceeded,
    userId: record.user.id,
    organizationId: record.organizationId,
    actorMembershipId: record.membershipId,
    branchId: activeBranchId,
    resource: 'AuthSession',
    resourceId: sessionId,
    client,
    audience,
  };
}

/**
 * Login rechazado. `INVALID_CREDENTIALS` cubre por igual el correo inexistente, la cuenta
 * bloqueada y la contraseña incorrecta: el registro no deja deducir más que la respuesta HTTP.
 * Solo cuando la contraseña fue válida (`VERTICAL_ACCESS_DENIED`) se identifica al usuario.
 */
export function loginFailedEvent(
  email: string,
  audience: TokenAudience,
  reason: LoginFailureReason,
  record: UserAuthRecord | null,
  client: AuthClientContext = NO_CLIENT,
): AuthAuditEvent {
  const identified = reason === 'VERTICAL_ACCESS_DENIED' && record !== null;
  return {
    action: AUTH_AUDIT_ACTIONS.loginFailed,
    userId: identified ? record.user.id : null,
    organizationId: identified ? record.organizationId : null,
    actorMembershipId: identified ? record.membershipId : null,
    branchId: null,
    resource: 'User',
    resourceId: null,
    client,
    audience,
    metadata: { reason, emailFingerprint: emailFingerprint(email) },
  };
}

export function loggedOutEvent(
  userId: string,
  sessionId: string,
  client: AuthClientContext = NO_CLIENT,
): AuthAuditEvent {
  return {
    action: AUTH_AUDIT_ACTIONS.loggedOut,
    userId,
    organizationId: null,
    actorMembershipId: null,
    branchId: null,
    resource: 'AuthSession',
    resourceId: sessionId,
    client,
    audience: null,
  };
}

export function loggedOutAllEvent(
  actor: { userId: string; organizationId: string; membershipId: string; sessionId: string },
  client: AuthClientContext = NO_CLIENT,
): AuthAuditEvent {
  return {
    action: AUTH_AUDIT_ACTIONS.loggedOutAll,
    userId: actor.userId,
    organizationId: actor.organizationId,
    actorMembershipId: actor.membershipId,
    branchId: null,
    resource: 'AuthSession',
    resourceId: actor.sessionId,
    client,
    audience: null,
  };
}

/**
 * Cambio explícito de sucursal. Core no conserva la sucursal anterior (viaja solo en el
 * access token de Dentistry), así que se registra la nueva en `branchId` y, como referencia,
 * la primera asignada en metadata.
 */
export function branchSwitchedEvent(
  record: UserAuthRecord,
  audience: TokenAudience,
  sessionId: string,
  branchId: string,
  client: AuthClientContext = NO_CLIENT,
): AuthAuditEvent {
  return {
    action: AUTH_AUDIT_ACTIONS.branchSwitched,
    userId: record.user.id,
    organizationId: record.organizationId,
    actorMembershipId: record.membershipId,
    branchId,
    resource: 'AuthSession',
    resourceId: sessionId,
    client,
    audience,
    metadata: { firstBranchId: record.branchIds[0] ?? null },
  };
}

/**
 * Escribe un evento sin bloquear el flujo: un fallo de auditoría no debe impedir ni revelar
 * nada en el login, pero tampoco se pierde en silencio, queda en el log del servidor.
 */
export async function recordBestEffort(
  audit: AuthAuditLog,
  logger: Pick<LoggerService, 'error'>,
  event: AuthAuditEvent,
): Promise<void> {
  try {
    await audit.record(event);
  } catch (error) {
    logger.error(
      `No se pudo escribir la auditoría ${event.action}: ${error instanceof Error ? error.message : String(error)}`,
      error instanceof Error ? error.stack : undefined,
    );
  }
}
