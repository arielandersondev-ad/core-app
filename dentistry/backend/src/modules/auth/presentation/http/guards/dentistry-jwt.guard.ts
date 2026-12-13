import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import { MANAGE_APPOINTMENTS_PERMISSION } from '../../../../appointment/domain/appointment-permissions.js';
import { DentistrySessionReader } from '../../../infrastructure/dentistry-session.reader.js';
import { DentistryTokenVerifier } from '../../../infrastructure/jwt/dentistry-token.verifier.js';
import type { AuthenticatedRequest } from '../decorators/current-principal.decorator.js';

@Injectable()
export class DentistryJwtGuard implements CanActivate {
  constructor(
    private readonly verifier: DentistryTokenVerifier,
    private readonly sessions: DentistrySessionReader,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    const authorization = request.headers.authorization;
    if (!authorization || !/^Bearer \S+$/.test(authorization)) {
      throw new UnauthorizedException('Access token requerido');
    }
    let verified;
    try {
      verified = await this.verifier.verify(authorization.slice(7));
    } catch {
      throw new UnauthorizedException('Access token inválido o expirado');
    }
    const { sessionId, ...principal } = verified;
    if (!(await this.sessions.isActive(sessionId, principal))) {
      throw new UnauthorizedException('Sesión revocada o expirada');
    }
    if (principal.permissions.includes(MANAGE_APPOINTMENTS_PERMISSION) &&
        !(await this.sessions.hasOwnerAppointmentPermission(principal))) {
      principal.permissions = principal.permissions.filter((code) => code !== MANAGE_APPOINTMENTS_PERMISSION);
    }
    (request as AuthenticatedRequest).user = principal;
    return true;
  }
}
