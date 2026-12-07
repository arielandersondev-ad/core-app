import {
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { UserRepository } from '../../../user/domain/repositories/user.repository.js';
import type { AuthResult } from '../contracts/auth-result.js';
import type { TokenAudience } from '../contracts/token-audience.js';
import { TOKEN_AUDIENCES } from '../contracts/token-audience.js';
import { VerticalAccessPolicy } from '../ports/vertical-access-policy.js';
import { AuthSessionRepository } from '../ports/auth-session.repository.js';
import {
  authSessionIdleTimeoutSeconds,
  REFRESH_REUSE_GRACE_MS,
} from '../contracts/auth-session-policy.js';
import { AuthSessionIssuer } from '../services/auth-session-issuer.js';
import {
  generateRefreshSecret,
  hashRefreshSecret,
  parseRefreshToken,
  refreshHashMatches,
} from '../services/refresh-token.js';
import type { BranchPreference } from '../services/active-branch.js';
import type { AuthClientContext } from '../ports/auth-audit.log.js';
import { branchSwitchedEvent } from '../services/auth-audit-events.js';

const INVALID_SESSION = 'Sesión inválida o expirada';
const REFRESH_IN_PROGRESS = 'La sesión se está renovando; reintenta la petición';

@Injectable()
export class RefreshSessionUseCase {
  constructor(
    private readonly sessions: AuthSessionRepository,
    private readonly users: UserRepository,
    private readonly verticalAccessPolicy: VerticalAccessPolicy,
    private readonly sessionIssuer: AuthSessionIssuer,
  ) {}

  /**
   * `branchPreference` solo aplica a Dentistry: la última sucursal usada (no estricta) o un
   * cambio explícito de sucursal (estricta), que se valida antes de rotar el refresh token
   * para que un cambio rechazado no invalide la sesión del cliente.
   */
  async execute(
    refreshToken: string,
    audience: TokenAudience,
    now = new Date(),
    branchPreference: BranchPreference | null = null,
    client: AuthClientContext = { ipAddress: null, userAgent: null },
  ): Promise<AuthResult> {
    const parsed = parseRefreshToken(refreshToken);
    if (!parsed) throw new UnauthorizedException(INVALID_SESSION);

    const session = await this.sessions.findById(parsed.sessionId);
    if (!session || session.revokedAt) throw new UnauthorizedException(INVALID_SESSION);

    if (!refreshHashMatches(parsed.secret, session.refreshTokenHash)) {
      // Token ya rotado. Dentro de la ventana de gracia es una carrera legítima entre
      // peticiones del mismo cliente; fuera de ella se trata como reutilización (robo).
      if (session.lastUsedAt && now.getTime() - session.lastUsedAt.getTime() < REFRESH_REUSE_GRACE_MS) {
        throw new ConflictException(REFRESH_IN_PROGRESS);
      }
      await this.sessions.revoke(session.id, now);
      throw new UnauthorizedException(INVALID_SESSION);
    }

    const lastActivity = session.lastUsedAt ?? session.createdAt;
    if (
      session.expiresAt.getTime() <= now.getTime() ||
      now.getTime() - lastActivity.getTime() > authSessionIdleTimeoutSeconds() * 1000
    ) {
      await this.sessions.revoke(session.id, now);
      throw new UnauthorizedException(INVALID_SESSION);
    }

    const record = await this.users.findAuthRecordByUserId(session.userId);
    if (
      !record ||
      (record.passwordChangedAt !== null &&
        record.passwordChangedAt.getTime() > session.createdAt.getTime())
    ) {
      await this.sessions.revoke(session.id, now);
      throw new UnauthorizedException(INVALID_SESSION);
    }

    if (
      audience === TOKEN_AUDIENCES.dentistry &&
      !(await this.verticalAccessPolicy.canAccessDentistry(record.organizationId, now))
    ) {
      throw new ForbiddenException('La organización no tiene acceso a Dentistry');
    }

    // Un cambio explícito de sucursal se valida antes de rotar y se audita en la misma
    // transacción que la rotación. Los refresh ordinarios no se auditan (volumen alto;
    // AuthSession.lastUsedAt ya registra su actividad).
    // La sucursal se resuelve una sola vez, antes de rotar: un cambio inválido se rechaza
    // sin tocar la sesión, y el token y la auditoría usan el mismo valor (HAG-119).
    const scope = this.sessionIssuer.branchScope(record, audience, branchPreference);
    const switchAudit =
      audience === TOKEN_AUDIENCES.dentistry && branchPreference?.strict && scope.activeBranchId
        ? branchSwitchedEvent(record, audience, session.id, scope.activeBranchId, client)
        : undefined;

    const secret = generateRefreshSecret();
    const rotated = await this.sessions.rotate(
      session.id,
      session.refreshTokenHash,
      hashRefreshSecret(secret),
      now,
      switchAudit,
    );
    if (!rotated) throw new ConflictException(REFRESH_IN_PROGRESS);

    return await this.sessionIssuer.issue(
      record,
      audience,
      { id: session.id, secret, expiresAt: session.expiresAt },
      now,
      scope,
    );
  }
}
