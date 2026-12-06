import { normalizeIp } from '@nestjs/throttler';
import type { Request } from 'express';
import { resolveClientIp } from '../../../../common/http/client-ip.js';
import type { RateLimitRule } from '../../../../common/http/rate-limit/rate-limit.guard.js';
import { parseRefreshToken } from '../../application/services/refresh-token.js';
import type { AuthenticatedRequest } from './types/authenticated-request.js';

/**
 * Límites estrictos de los endpoints sensibles de Core (HAG-124). Los BFF llaman desde los
 * servidores de Vercel, así que la IP sola no distingue usuarios: las claves principales
 * son el correo, la sesión o el actor; la IP del cliente (reenviada por el BFF) es un tope
 * adicional o la alternativa cuando el cuerpo no trae una clave válida.
 */

const MINUTE = 60_000;
const MAX_EMAIL_KEY_LENGTH = 320;

function clientIpKey(request: Request): string {
  const ip = resolveClientIp(request);
  return ip ? `ip:${normalizeIp(ip)}` : 'ip:unknown';
}

function bodyField(request: Request, field: string): unknown {
  const body: unknown = request.body;
  return body && typeof body === 'object' ? (body as Record<string, unknown>)[field] : undefined;
}

/** Correo en minúsculas y sin espacios; sin correo utilizable, la IP del cliente. */
export function loginEmailKey(request: Request): string {
  const email = bodyField(request, 'email');
  const normalized = typeof email === 'string' ? email.trim().toLowerCase() : '';
  return normalized ? `email:${normalized.slice(0, MAX_EMAIL_KEY_LENGTH)}` : clientIpKey(request);
}

/** Sesión del `refresh_token` del cuerpo (solo se interpreta, no se valida aquí). */
export function refreshSessionKey(request: Request): string {
  const parsed = parseRefreshToken(bodyField(request, 'refresh_token'));
  return parsed ? `session:${parsed.sessionId}` : `invalid-session:${clientIpKey(request)}`;
}

/** Actor autenticado (`sub` del JWT ya verificado por JwtAuthGuard). */
export function actorKey(request: Request): string {
  const sub = (request as AuthenticatedRequest).user?.sub;
  return sub ? `actor:${sub}` : clientIpKey(request);
}

export const AUTH_RATE_LIMITS = {
  /** Mismo correo: 10 intentos cada 15 min (el bloqueo de cuenta salta antes, a los 5 fallos). */
  loginEmail: { name: 'login-email', limit: 10, ttlMs: 15 * MINUTE, key: loginEmailKey },
  /** Misma IP de cliente: 100 intentos cada 15 min (una clínica tras una sola IP pública). */
  loginIp: { name: 'login-ip', limit: 100, ttlMs: 15 * MINUTE, key: clientIpKey },
  /**
   * Renovación: 30 por minuto y sesión. El proxy del BFF renueva una vez por access token,
   * pero varias pestañas/peticiones simultáneas pueden intentarlo a la vez (409 a las demás).
   */
  refresh: { name: 'refresh', limit: 30, ttlMs: MINUTE, key: refreshSessionKey },
  /** Cambio de sucursal: 20 cada 5 min por sesión. */
  switchBranch: { name: 'switch-branch', limit: 20, ttlMs: 5 * MINUTE, key: refreshSessionKey },
  /** Cambio de contraseña propio: 10 cada 15 min por sesión. */
  changePassword: { name: 'change-password', limit: 10, ttlMs: 15 * MINUTE, key: refreshSessionKey },
  /** Restablecer la contraseña de otra persona: 20 cada 15 min por actor. */
  passwordReset: { name: 'password-reset', limit: 20, ttlMs: 15 * MINUTE, key: actorKey },
  /** Canje de desarrollo: 60 por minuto por IP de cliente. */
  devExchange: { name: 'dev-exchange', limit: 60, ttlMs: MINUTE, key: clientIpKey },
} satisfies Record<string, RateLimitRule>;
