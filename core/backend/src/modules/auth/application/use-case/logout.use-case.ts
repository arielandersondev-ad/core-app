import { Injectable } from '@nestjs/common';
import { AuthSessionRepository } from '../ports/auth-session.repository.js';
import { parseRefreshToken, refreshHashMatches } from '../services/refresh-token.js';
import type { AuthClientContext } from '../ports/auth-audit.log.js';
import { loggedOutAllEvent, loggedOutEvent } from '../services/auth-audit-events.js';

const NO_CLIENT: AuthClientContext = { ipAddress: null, userAgent: null };

export type LogoutAllActor = {
  userId: string;
  organizationId: string;
  membershipId: string;
  sessionId: string;
};

@Injectable()
export class LogoutUseCase {
  constructor(private readonly sessions: AuthSessionRepository) {}

  /** Revoca la sesión del refresh token. Es idempotente y no revela si la sesión existía. */
  async execute(refreshToken: string, now = new Date(), client: AuthClientContext = NO_CLIENT): Promise<void> {
    const parsed = parseRefreshToken(refreshToken);
    if (!parsed) return;

    const session = await this.sessions.findById(parsed.sessionId);
    if (
      !session ||
      session.revokedAt ||
      !refreshHashMatches(parsed.secret, session.refreshTokenHash)
    ) {
      return;
    }
    // La auditoría va en la misma transacción que la revocación.
    await this.sessions.revoke(session.id, now, loggedOutEvent(session.userId, session.id, client));
  }

  /** Revoca todas las sesiones activas del usuario (cerrar sesión en todos los dispositivos). */
  async executeForUser(
    actor: LogoutAllActor,
    now = new Date(),
    client: AuthClientContext = NO_CLIENT,
  ): Promise<void> {
    await this.sessions.revokeAllForUser(actor.userId, now, loggedOutAllEvent(actor, client));
  }
}
