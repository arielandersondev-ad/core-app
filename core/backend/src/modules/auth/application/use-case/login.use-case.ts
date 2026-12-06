import { ForbiddenException, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { UserRepository } from '../../../user/domain/repositories/user.repository.js';
import { PasswordHasher } from '../../../user/domain/services/password-hasher.js';
import type { AuthResult } from '../contracts/auth-result.js';
import type { TokenAudience } from '../contracts/token-audience.js';
import { TOKEN_AUDIENCES } from '../contracts/token-audience.js';
import { VerticalAccessPolicy } from '../ports/vertical-access-policy.js';
import { AuthSessionRepository } from '../ports/auth-session.repository.js';
import {
  authSessionLifetimeSeconds,
  FAILED_LOGIN_LOCK_DURATION_MS,
  FAILED_LOGIN_MAX_ATTEMPTS,
} from '../contracts/auth-session-policy.js';
import { AuthSessionIssuer } from '../services/auth-session-issuer.js';
import { generateRefreshSecret, hashRefreshSecret } from '../services/refresh-token.js';
import { lastUsedBranch, selectActiveBranch } from '../services/active-branch.js';
import { AuthAuditLog, type AuthClientContext } from '../ports/auth-audit.log.js';
import {
  loginFailedEvent,
  loginSucceededEvent,
  recordBestEffort,
} from '../services/auth-audit-events.js';
import { LoginDto } from '../../presentation/dto/login.dto.js';

export type LoginClientContext = AuthClientContext;

@Injectable()
export class LoginUseCase {
  private dummyHash?: Promise<string>;
  /** Público para que los tests puedan observar los fallos de auditoría registrados. */
  logger: Pick<Logger, 'error'> = new Logger(LoginUseCase.name);

  constructor(
    private readonly userRepo: UserRepository,
    private readonly passwordHasher: PasswordHasher,
    private readonly verticalAccessPolicy: VerticalAccessPolicy,
    private readonly sessions: AuthSessionRepository,
    private readonly sessionIssuer: AuthSessionIssuer,
    private readonly audit: AuthAuditLog,
  ) {}

  async execute(
    credentials: LoginDto,
    audience: TokenAudience,
    client: LoginClientContext = { ipAddress: null, userAgent: null },
  ): Promise<AuthResult> {
    const record = await this.userRepo.findAuthRecord(credentials.email);

    if (!record) {
      // Igualar el costo del caso "usuario existe" para no revelar cuentas por tiempo de respuesta.
      await this.passwordHasher.verify(credentials.password, await this.getDummyHash());
      await this.recordFailure(credentials.email, audience, 'INVALID_CREDENTIALS', null, client);
      throw new UnauthorizedException('Credenciales inválidas');
    }

    const now = new Date();
    const valid = await this.passwordHasher.verify(credentials.password, record.passwordHash);
    if (!valid) {
      await this.userRepo.registerFailedLogin(record.user.id, {
        maxAttempts: FAILED_LOGIN_MAX_ATTEMPTS,
        lockDurationMs: FAILED_LOGIN_LOCK_DURATION_MS,
        now,
      });
      await this.recordFailure(credentials.email, audience, 'INVALID_CREDENTIALS', record, client);
      throw new UnauthorizedException('Credenciales inválidas');
    }
    await this.userRepo.clearFailedLogins(record.user.id);

    if (
      audience === TOKEN_AUDIENCES.dentistry &&
      !(await this.verticalAccessPolicy.canAccessDentistry(record.organizationId, now))
    ) {
      await this.recordFailure(credentials.email, audience, 'VERTICAL_ACCESS_DENIED', record, client);
      throw new ForbiddenException('La organización no tiene acceso a Dentistry');
    }

    const secret = generateRefreshSecret();
    const session = await this.sessions.create({
      userId: record.user.id,
      refreshTokenHash: hashRefreshSecret(secret),
      ipAddress: client.ipAddress,
      userAgent: client.userAgent,
      expiresAt: new Date(now.getTime() + authSessionLifetimeSeconds() * 1000),
    });

    // La sucursal preferida (la última usada) es solo una preferencia: si ya no es válida
    // se entra a la primera asignada en lugar de rechazar el login. Solo cuenta si la usó
    // este mismo usuario (HAG-116): el navegador puede ser compartido.
    const branchPreference = lastUsedBranch(
      credentials.preferredBranchId,
      credentials.preferredBranchUserId,
    );

    const result = await this.sessionIssuer.issue(
      record,
      audience,
      { id: session.id, secret, expiresAt: session.expiresAt },
      now,
      branchPreference,
    );

    // Misma regla que el emisor: en Dentistry el token lleva una sola sucursal activa.
    const activeBranchId =
      audience === TOKEN_AUDIENCES.dentistry
        ? (selectActiveBranch(record, branchPreference)[0] ?? null)
        : null;
    await recordBestEffort(
      this.audit,
      this.logger,
      loginSucceededEvent(record, audience, session.id, activeBranchId, client),
    );
    return result;
  }

  private async recordFailure(
    email: string,
    audience: TokenAudience,
    reason: 'INVALID_CREDENTIALS' | 'VERTICAL_ACCESS_DENIED',
    record: Parameters<typeof loginFailedEvent>[3],
    client: LoginClientContext,
  ): Promise<void> {
    await recordBestEffort(
      this.audit,
      this.logger,
      loginFailedEvent(email, audience, reason, record, client),
    );
  }

  private getDummyHash(): Promise<string> {
    this.dummyHash ??= this.passwordHasher.hash(generateRefreshSecret());
    return this.dummyHash;
  }
}
