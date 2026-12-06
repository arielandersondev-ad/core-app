import {
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { UserRepository } from '../../../user/domain/repositories/user.repository.js';
import { PasswordHasher } from '../../../user/domain/services/password-hasher.js';
import { assertPasswordPolicy } from '../../../user/application/password-policy.js';
import type { AuthResult } from '../contracts/auth-result.js';
import { TOKEN_AUDIENCES, type TokenAudience } from '../contracts/token-audience.js';
import {
  authSessionIdleTimeoutSeconds,
  authSessionLifetimeSeconds,
  FAILED_LOGIN_LOCK_DURATION_MS,
  FAILED_LOGIN_MAX_ATTEMPTS,
} from '../contracts/auth-session-policy.js';
import { AuthSessionRepository, type AuthSessionRecord } from '../ports/auth-session.repository.js';
import { VerticalAccessPolicy } from '../ports/vertical-access-policy.js';
import type { AuthClientContext } from '../ports/auth-audit.log.js';
import {
  PASSWORD_AUDIT_ACTIONS,
  PasswordChangeRepository,
} from '../ports/password-change.repository.js';
import { AuthSessionIssuer } from '../services/auth-session-issuer.js';
import type { BranchPreference } from '../services/active-branch.js';
import {
  generateRefreshSecret,
  hashRefreshSecret,
  parseRefreshToken,
  refreshHashMatches,
} from '../services/refresh-token.js';

export type ChangeOwnPasswordInput = {
  /** Identifica la sesión, como en el cambio de sucursal: no se rota ni se revoca aquí. */
  refreshToken: string;
  currentPassword: string;
  newPassword: string;
  /** Última sucursal usada: la sesión nueva conserva la sucursal activa si sigue siendo válida. */
  branchPreference: BranchPreference | null;
};

function invalidSession(): UnauthorizedException {
  return new UnauthorizedException({
    statusCode: 401,
    code: 'INVALID_SESSION',
    message: 'Sesión inválida o expirada',
  });
}

function invalidCurrentPassword(): UnauthorizedException {
  return new UnauthorizedException({
    statusCode: 401,
    code: 'INVALID_CURRENT_PASSWORD',
    message: 'La contraseña actual no es correcta.',
  });
}

/** Sin tiempos ni intentos restantes: no se revela el estado del contador. */
function accountLocked(): HttpException {
  return new HttpException(
    { statusCode: HttpStatus.LOCKED, code: 'ACCOUNT_LOCKED', message: 'Inténtalo más tarde.' },
    HttpStatus.LOCKED,
  );
}

/**
 * Cambio de contraseña del propio usuario (HAG-121). Exige la contraseña actual, comparte
 * el contador de intentos fallidos con el login y, si tiene éxito, revoca todas las sesiones
 * del usuario (Core y Dentistry, incluida la actual) y emite una nueva en la misma transacción.
 */
@Injectable()
export class ChangeOwnPasswordUseCase {
  constructor(
    private readonly sessions: AuthSessionRepository,
    private readonly users: UserRepository,
    private readonly passwordHasher: PasswordHasher,
    private readonly verticalAccessPolicy: VerticalAccessPolicy,
    private readonly sessionIssuer: AuthSessionIssuer,
    private readonly passwordChanges: PasswordChangeRepository,
  ) {}

  async execute(
    input: ChangeOwnPasswordInput,
    audience: TokenAudience,
    client: AuthClientContext = { ipAddress: null, userAgent: null },
    now = new Date(),
  ): Promise<AuthResult> {
    const session = await this.activeSession(input.refreshToken, now);

    const record = await this.users.findAuthRecordByUserId(session.userId);
    if (
      !record ||
      (record.passwordChangedAt !== null &&
        record.passwordChangedAt.getTime() > session.createdAt.getTime())
    ) {
      throw invalidSession();
    }

    if (
      audience === TOKEN_AUDIENCES.dentistry &&
      !(await this.verticalAccessPolicy.canAccessDentistry(record.organizationId, now))
    ) {
      throw new ForbiddenException({
        statusCode: 403,
        code: 'VERTICAL_ACCESS_DENIED',
        message: 'La organización no tiene acceso a Dentistry',
      });
    }

    if (record.lockedUntil && record.lockedUntil.getTime() > now.getTime()) throw accountLocked();

    if (!(await this.passwordHasher.verify(input.currentPassword, record.passwordHash))) {
      const locked = await this.users.registerFailedLogin(record.user.id, {
        maxAttempts: FAILED_LOGIN_MAX_ATTEMPTS,
        lockDurationMs: FAILED_LOGIN_LOCK_DURATION_MS,
        now,
      });
      if (locked) {
        // Quien adivina con una sesión robada la pierde al alcanzar el bloqueo.
        await this.sessions.revokeAllForUser(record.user.id, now);
        throw accountLocked();
      }
      throw invalidCurrentPassword();
    }
    await this.users.clearFailedLogins(record.user.id);

    await assertPasswordPolicy(input.newPassword, {
      email: record.user.email,
      current: { passwordHash: record.passwordHash, hasher: this.passwordHasher },
    });

    // La sucursal y el hash se resuelven antes de abrir la transacción (bcrypt es lento).
    const scope = this.sessionIssuer.branchScope(record, audience, input.branchPreference);
    const passwordHash = await this.passwordHasher.hash(input.newPassword);
    const secret = generateRefreshSecret();
    const expiresAt = new Date(now.getTime() + authSessionLifetimeSeconds() * 1000);

    const changed = await this.passwordChanges.replacePassword({
      userId: record.user.id,
      passwordHash,
      expectedPasswordHash: record.passwordHash,
      changedAt: now,
      newSession: {
        userId: record.user.id,
        refreshTokenHash: hashRefreshSecret(secret),
        ipAddress: client.ipAddress,
        userAgent: client.userAgent,
        expiresAt,
      },
      audit: {
        action: PASSWORD_AUDIT_ACTIONS.changed,
        userId: record.user.id,
        organizationId: record.organizationId,
        actorMembershipId: record.membershipId,
        branchId: scope.activeBranchId,
        client,
        metadata: { method: 'SELF', audience },
      },
    });
    // Otro cambio concurrente ya reemplazó la contraseña y revocó esta sesión.
    if (!changed?.session) throw invalidSession();

    return await this.sessionIssuer.issue(
      record,
      audience,
      { id: changed.session.id, secret, expiresAt: changed.session.expiresAt },
      now,
      scope,
    );
  }

  /**
   * Misma validación que el refresh, sin sus efectos: no rota, no revoca ni trata un token
   * ya rotado como reutilización. Cualquier fallo es un 401 INVALID_SESSION.
   */
  private async activeSession(refreshToken: string, now: Date): Promise<AuthSessionRecord> {
    const parsed = parseRefreshToken(refreshToken);
    if (!parsed) throw invalidSession();

    const session = await this.sessions.findById(parsed.sessionId);
    if (!session || session.revokedAt || !refreshHashMatches(parsed.secret, session.refreshTokenHash)) {
      throw invalidSession();
    }

    const lastActivity = session.lastUsedAt ?? session.createdAt;
    if (
      session.expiresAt.getTime() <= now.getTime() ||
      now.getTime() - lastActivity.getTime() > authSessionIdleTimeoutSeconds() * 1000
    ) {
      throw invalidSession();
    }
    return session;
  }
}
