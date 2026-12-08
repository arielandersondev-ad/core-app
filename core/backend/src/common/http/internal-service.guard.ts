import { createHash, timingSafeEqual } from 'node:crypto';
import { type CanActivate, type ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';

/**
 * Autenticación servicio→servicio (HAG-146). Los backends de los verticales (p. ej.
 * Dentistry) llaman directamente a las rutas `/internal/*` de Core, sin BFF ni JWT de
 * usuario: sus tokens tienen otra audiencia. Comparten `CORE_INTERNAL_SERVICE_SECRET`.
 */
export const INTERNAL_SERVICE_SECRET_HEADER = 'x-internal-service-secret';
/** Igual que el secreto BFF: un valor más corto se trata como no configurado. */
export const MIN_INTERNAL_SERVICE_SECRET_LENGTH = 32;

/** Secreto de servicio interno, o `null` si falta o es demasiado corto. */
export function internalServiceSecret(env: Record<string, string | undefined> = process.env): string | null {
  const secret = env.CORE_INTERNAL_SERVICE_SECRET?.trim();
  return secret && secret.length >= MIN_INTERNAL_SERVICE_SECRET_LENGTH ? secret : null;
}

function digest(value: string): Buffer {
  // Mismo tamaño siempre: `timingSafeEqual` no filtra la longitud del secreto.
  return createHash('sha256').update(value, 'utf8').digest();
}

function internalAuthRequired(): UnauthorizedException {
  return new UnauthorizedException({
    statusCode: 401,
    code: 'INTERNAL_AUTH_REQUIRED',
    message: 'Se requiere autenticación de servicio interno.',
  });
}

@Injectable()
export class InternalServiceGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const secret = internalServiceSecret();
    const header = context.switchToHttp().getRequest<Request>().headers[INTERNAL_SERVICE_SECRET_HEADER];
    const provided = Array.isArray(header) ? header[0] : header;
    if (!secret || typeof provided !== 'string' || !timingSafeEqual(digest(provided), digest(secret))) {
      throw internalAuthRequired();
    }
    return true;
  }
}
