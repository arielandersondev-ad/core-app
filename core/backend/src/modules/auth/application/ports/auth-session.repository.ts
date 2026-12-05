import type { AuthAuditEvent } from './auth-audit.log.js';

export type AuthSessionRecord = {
  id: string;
  userId: string;
  refreshTokenHash: string;
  expiresAt: Date;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
};

export type NewAuthSession = {
  userId: string;
  refreshTokenHash: string;
  ipAddress: string | null;
  userAgent: string | null;
  expiresAt: Date;
};

export abstract class AuthSessionRepository {
  abstract create(input: NewAuthSession): Promise<AuthSessionRecord>;
  abstract findById(id: string): Promise<AuthSessionRecord | null>;
  /**
   * Reemplaza el hash solo si sigue siendo el esperado y la sesión no fue revocada.
   * Con `audit`, el evento se escribe en la misma transacción y solo si la rotación ocurrió.
   */
  abstract rotate(
    id: string,
    expectedHash: string,
    nextHash: string,
    usedAt: Date,
    audit?: AuthAuditEvent,
  ): Promise<boolean>;
  /** Con `audit`, el evento se escribe en la misma transacción y solo si la sesión estaba activa. */
  abstract revoke(id: string, revokedAt: Date, audit?: AuthAuditEvent): Promise<void>;
  /**
   * Con `audit`, el evento se escribe en la misma transacción con `revokedSessions`
   * (número de sesiones revocadas) añadido a su metadata.
   */
  abstract revokeAllForUser(userId: string, revokedAt: Date, audit?: AuthAuditEvent): Promise<number>;
}
