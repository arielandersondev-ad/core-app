import { Injectable } from '@nestjs/common';
import { normalizeIp, ThrottlerGuard } from '@nestjs/throttler';
import { resolveClientIp } from '../client-ip.js';
import { TooManyRequestsException } from './too-many-requests.exception.js';

/**
 * Límite global por cliente (HAG-124). La clave es la IP del usuario final que reenvía el BFF
 * con su secreto; sin secreto, la del socket/proxy de confianza. Las IPv6 se agrupan por /64.
 */
@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  protected override async getTracker(req: Record<string, any>): Promise<string> {
    const ip = resolveClientIp(req as Parameters<typeof resolveClientIp>[0]);
    return ip ? normalizeIp(ip, this.ipv6SubnetPrefix) : 'unknown';
  }

  // `Retry-After` ya lo fija ThrottlerGuard antes de llamar a este método.
  protected override async throwThrottlingException(): Promise<void> {
    throw new TooManyRequestsException();
  }
}
