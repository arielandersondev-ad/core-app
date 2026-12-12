import { createPublicKey, type KeyObject } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { jwtVerify, type JWTPayload } from 'jose';
import { AccessTokenVerifier } from '../../../application/ports/access-token-verifier.js';
import type { AuthenticatedPrincipal } from '../../../application/contracts/authenticated-principal.js';
import { loadJwtKey } from './jwt-key.loader.js';
import { UUID_PATTERN } from '../../../../../common/validation/uuid-pattern.js';
import { TOKEN_AUDIENCES, type TokenAudience } from '../../../application/contracts/token-audience.js';
import { accessTokenLifetimeSeconds } from '../../../application/contracts/access-token-lifetime.js';

function requiredString(payload: JWTPayload, claim: string): string {
  const value = payload[claim];
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`Claim JWT inválido: ${claim}`);
  }
  return value;
}

function requiredUuid(payload: JWTPayload, claim: string): string {
  const value = requiredString(payload, claim);
  if (!UUID_PATTERN.test(value)) {
    throw new Error(`Claim JWT inválido: ${claim}`);
  }
  return value;
}

function requiredStringArray(
  payload: JWTPayload,
  claim: string,
  pattern: RegExp,
): string[] {
  const value = payload[claim];
  if (
    !Array.isArray(value) ||
    value.some((item) => typeof item !== 'string' || !pattern.test(item))
  ) {
    throw new Error(`Claim JWT inválido: ${claim}`);
  }
  return [...new Set(value)];
}

abstract class SingleAudienceVerifier extends AccessTokenVerifier {
  private readonly publicKey: KeyObject;
  private readonly issuer: string;
  protected abstract readonly audience: TokenAudience;

  constructor() {
    super();
    this.publicKey = loadJwtKey(
      'JWT_PUBLIC_KEY_PATH',
      'secrets/jwt-public.pem',
      (pem) => createPublicKey(pem),
    );
    this.issuer = process.env['JWT_ISSUER'] ?? 'core-auth';
  }

  async verify(token: string): Promise<AuthenticatedPrincipal> {
    const { payload, protectedHeader } = await jwtVerify(token, this.publicKey, {
      algorithms: ['RS256'],
      issuer: this.issuer,
      audience: this.audience,
    });

    if (protectedHeader.typ !== 'at+jwt') {
      throw new Error('Tipo de token inválido');
    }

    if (payload.aud !== this.audience) {
      throw new Error(`El token debe tener una única audiencia ${this.audience}`);
    }

    const issuedAt = payload.iat;
    const expiresAt = payload.exp;
    if (typeof issuedAt !== 'number' || typeof expiresAt !== 'number' ||
      !Number.isSafeInteger(issuedAt) || !Number.isSafeInteger(expiresAt) ||
      expiresAt <= issuedAt || expiresAt - issuedAt > accessTokenLifetimeSeconds()) {
      throw new Error('Vigencia del token inválida');
    }

    requiredUuid(payload, 'jti');
    const sub = payload.sub;
    if (typeof sub !== 'string' || !UUID_PATTERN.test(sub)) {
      throw new Error('Claim JWT inválido: sub');
    }

    return {
      sub,
      sessionId: requiredUuid(payload, 'sid'),
      membershipId: requiredUuid(payload, 'membershipId'),
      organizationId: requiredUuid(payload, 'organizationId'),
      branchIds: requiredStringArray(payload, 'branchIds', UUID_PATTERN),
      permissions: requiredStringArray(payload, 'permissions', this.audience === TOKEN_AUDIENCES.dentistry
        ? /^dentistry:[a-z][a-z0-9-]*(?::[a-z][a-z0-9-]*)+$/
        : /^(?!dentistry:)[a-z][a-z0-9-]*(?::[a-z][a-z0-9-]*)+$/),
    };
  }
}

@Injectable()
export class JoseAccessTokenVerifier extends SingleAudienceVerifier {
  protected readonly audience = TOKEN_AUDIENCES.core;

  constructor() {
    super();
    if ((process.env['JWT_CORE_AUDIENCE'] ?? this.audience) !== this.audience) {
      throw new Error('JWT_CORE_AUDIENCE debe ser core-api');
    }
  }
}

/** Solo para el controlador de Equipo, nunca se registra como AccessTokenVerifier de Core. */
@Injectable()
export class ClinicTeamTokenVerifier extends SingleAudienceVerifier {
  protected readonly audience = TOKEN_AUDIENCES.dentistry;
}
