import { Injectable } from '@nestjs/common';
import type { UserAuthRecord } from '../../../user/domain/entities/user.entity.js';
import { AccessTokenIssuer } from '../ports/access-token-issuer.js';
import type { AuthResult } from '../contracts/auth-result.js';
import type { AuthenticatedPrincipal } from '../contracts/authenticated-principal.js';
import { TOKEN_AUDIENCES, type TokenAudience } from '../contracts/token-audience.js';
import { selectActiveBranch, type BranchPreference } from './active-branch.js';
import { accessTokenLifetimeSeconds } from '../contracts/access-token-lifetime.js';
import { permissionsForAudience } from './audience-permission-filter.js';
import { formatRefreshToken } from './refresh-token.js';

export type IssuedSession = { id: string; secret: string; expiresAt: Date };

/**
 * Sucursales que llevará el token (HAG-119). Se resuelven una sola vez y la misma instancia
 * alimenta el token y la auditoría, para que nunca diverjan.
 */
export type SessionBranchScope = {
  readonly branchIds: readonly string[];
  /** Sucursal activa de Dentistry; null en Core o si no tiene sucursales. */
  readonly activeBranchId: string | null;
};

@Injectable()
export class AuthSessionIssuer {
  constructor(private readonly tokenIssuer: AccessTokenIssuer) {}

  /**
   * Dentistry trabaja con una sola sucursal activa; el token de Core conserva todas.
   * Con una preferencia `strict` inválida lanza 403 sin efectos: llamarlo antes de rotar.
   */
  branchScope(
    record: UserAuthRecord,
    audience: TokenAudience,
    branchPreference?: BranchPreference | null,
  ): SessionBranchScope {
    if (audience !== TOKEN_AUDIENCES.dentistry) {
      return { branchIds: [...record.branchIds], activeBranchId: null };
    }
    const branchIds = selectActiveBranch(record, branchPreference);
    return { branchIds, activeBranchId: branchIds[0] ?? null };
  }

  async issue(
    record: UserAuthRecord,
    audience: TokenAudience,
    session: IssuedSession,
    now: Date,
    scope: SessionBranchScope,
  ): Promise<AuthResult> {
    const principal: AuthenticatedPrincipal = {
      sub: record.user.id,
      sessionId: session.id,
      membershipId: record.membershipId,
      organizationId: record.organizationId,
      branchIds: [...scope.branchIds],
      permissions: permissionsForAudience(record.permissions, audience),
    };

    return {
      access_token: await this.tokenIssuer.sign(principal, audience),
      token_type: 'Bearer',
      expires_in: accessTokenLifetimeSeconds(),
      refresh_token: formatRefreshToken(session.id, session.secret),
      refresh_expires_in: Math.max(
        1,
        Math.floor((session.expiresAt.getTime() - now.getTime()) / 1000),
      ),
    };
  }
}
