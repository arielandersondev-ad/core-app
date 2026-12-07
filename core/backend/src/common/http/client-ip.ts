import { createHash, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import { bffSharedSecret, MIN_BFF_SECRET_LENGTH } from './http-security.config.js';

/** Secreto compartido que el BFF (Next.js) envía en cada llamada servidor→backend. */
export const BFF_SECRET_HEADER = 'x-bff-secret';
/** IP del navegador según el BFF. Solo se usa si llega junto con el secreto correcto. */
export const CLIENT_IP_HEADER = 'x-client-ip';

type ClientIpRequest = Pick<Request, 'headers' | 'ip'> & { socket?: { remoteAddress?: string } };

function digest(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

function singleHeader(request: ClientIpRequest, name: string): string | undefined {
  const value = request.headers[name];
  return Array.isArray(value) ? value[0] : value;
}

/** IP literal válida (sin puerto) o `null`; las IPv4 mapeadas en IPv6 se devuelven como IPv4. */
export function normalizeClientIp(value: string | undefined | null): string | null {
  const candidate = value?.trim();
  if (!candidate || candidate.length > 45) return null;
  const unmapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(candidate)?.[1] ?? candidate;
  return isIP(unmapped) ? unmapped.toLowerCase() : null;
}

/**
 * ¿La petición viene del BFF? Compara el secreto en tiempo constante. Sin `BFF_SHARED_SECRET`
 * configurado nunca se confía en las cabeceras del cliente.
 */
export function isTrustedBffRequest(request: ClientIpRequest, env = process.env): boolean {
  const secret = bffSharedSecret(env);
  if (!secret || secret.length < MIN_BFF_SECRET_LENGTH) return false;
  const provided = singleHeader(request, BFF_SECRET_HEADER);
  return typeof provided === 'string' && timingSafeEqual(digest(provided), digest(secret));
}

/**
 * IP del usuario final. Si la petición trae el secreto del BFF se usa `x-client-ip`; si no,
 * la IP que resuelve Express (socket, o `X-Forwarded-For` según `TRUST_PROXY`).
 */
export function resolveClientIp(request: ClientIpRequest, env = process.env): string | null {
  if (isTrustedBffRequest(request, env)) {
    const forwarded = normalizeClientIp(singleHeader(request, CLIENT_IP_HEADER));
    if (forwarded) return forwarded;
  }
  return normalizeClientIp(request.ip ?? request.socket?.remoteAddress);
}

/** Sustituye a `@Ip()`: IP del usuario final resuelta con {@link resolveClientIp}. */
export const ClientIp = createParamDecorator((_data: unknown, context: ExecutionContext) =>
  resolveClientIp(context.switchToHttp().getRequest<Request>()),
);
