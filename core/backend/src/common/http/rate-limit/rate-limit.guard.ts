import { createHash } from 'node:crypto';
import {
  applyDecorators,
  type CanActivate,
  type ExecutionContext,
  Injectable,
  SetMetadata,
  UseGuards,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { InjectThrottlerStorage, type ThrottlerStorage } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { TooManyRequestsException } from './too-many-requests.exception.js';

/**
 * Regla de un endpoint sensible: `limit` peticiones por ventana de `ttlMs` para cada clave.
 * Al superarse, la clave queda bloqueada durante otra ventana completa.
 */
export type RateLimitRule = {
  name: string;
  limit: number;
  ttlMs: number;
  /** Clave de la regla (correo, sesión, actor, IP...). Nunca vacía: debe tener una alternativa. */
  key: (request: Request) => string;
};

const RATE_LIMIT_RULES = 'app:rate-limit-rules';

function storageKey(rule: RateLimitRule, value: string): string {
  // Los correos y sesiones no se guardan en claro en la memoria del limitador.
  return createHash('sha256').update(`${rule.name}\u0000${value}`, 'utf8').digest('hex');
}

/**
 * Aplica las reglas de {@link RateLimit} con el almacenamiento de `@nestjs/throttler`. Se
 * evalúan todas (cada intento cuenta en cada clave) y responde 429 con `Retry-After` si
 * alguna está bloqueada.
 */
@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @InjectThrottlerStorage() private readonly storage: ThrottlerStorage,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const rules =
      this.reflector.getAllAndOverride<RateLimitRule[] | undefined>(RATE_LIMIT_RULES, [
        context.getHandler(),
        context.getClass(),
      ]) ?? [];
    if (!rules.length) return true;
    const http = context.switchToHttp();
    const request = http.getRequest<Request>();
    let retryAfterSeconds = 0;
    for (const rule of rules) {
      const record = await this.storage.increment(
        storageKey(rule, rule.key(request)),
        rule.ttlMs,
        rule.limit,
        rule.ttlMs,
        rule.name,
      );
      if (record.isBlocked) retryAfterSeconds = Math.max(retryAfterSeconds, record.timeToBlockExpire, 1);
    }
    if (retryAfterSeconds > 0) {
      http.getResponse<Response>().setHeader('Retry-After', String(retryAfterSeconds));
      throw new TooManyRequestsException();
    }
    return true;
  }
}

/**
 * Límites estrictos de un endpoint o controlador. En un método corre después de los guards
 * del controlador, así que una regla puede usar el principal autenticado.
 */
export const RateLimit = (...rules: RateLimitRule[]) =>
  applyDecorators(SetMetadata(RATE_LIMIT_RULES, rules), UseGuards(RateLimitGuard));
