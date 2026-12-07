import type { AuthClientContext } from './auth-audit.log.js';
import type { AuthSessionRecord, NewAuthSession } from './auth-session.repository.js';

/** Códigos de auditoría de los cambios de contraseña (HAG-121 y HAG-122). */
export const PASSWORD_AUDIT_ACTIONS = {
  changed: 'PASSWORD_CHANGED',
  reset: 'PASSWORD_RESET',
} as const;

export type PasswordAuditAction = (typeof PASSWORD_AUDIT_ACTIONS)[keyof typeof PASSWORD_AUDIT_ACTIONS];

/**
 * Evento de auditoría del cambio. El recurso es la `UserCredential` afectada (lo pone el
 * repositorio). `userId`/`actorMembershipId` identifican a quien actúa, como en
 * MEMBERSHIP_ROLES_REPLACED. Nunca lleva la contraseña ni el hash.
 */
export type PasswordChangeAudit = {
  action: PasswordAuditAction;
  userId: string;
  organizationId: string | null;
  actorMembershipId: string | null;
  branchId: string | null;
  client: AuthClientContext;
  /** El repositorio añade `schemaVersion` y `revokedSessions`. */
  metadata: Record<string, string | number | null>;
};

export type PasswordChange = {
  /** Dueño de la credencial. */
  userId: string;
  passwordHash: string;
  /**
   * Hash contra el que se verificó la contraseña actual. Si ya no coincide (otro cambio
   * concurrente), no se aplica nada y se devuelve null.
   */
  expectedPasswordHash?: string;
  /** Se escribe como `passwordChangedAt`, `revokedAt` y `createdAt` de la sesión nueva. */
  changedAt: Date;
  /** Solo en el cambio propio: la sesión que sustituye a todas las revocadas. */
  newSession?: NewAuthSession;
  audit: PasswordChangeAudit;
};

export type PasswordChangeResult = {
  revokedSessions: number;
  session: AuthSessionRecord | null;
};

export abstract class PasswordChangeRepository {
  /**
   * En una sola transacción: hash nuevo, `passwordChangedAt`, desbloqueo, revocación de
   * todas las sesiones del usuario, sesión nueva opcional y auditoría.
   * Devuelve null si la credencial no existe, está borrada o cambió entretanto.
   */
  abstract replacePassword(change: PasswordChange): Promise<PasswordChangeResult | null>;
}
