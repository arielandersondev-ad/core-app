import {CanActivate,ExecutionContext,ForbiddenException,Injectable,UnauthorizedException,}from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { CORE_ACCESS_KEY, type CoreAccess } from '../decorators/require-core-access.decorator.js';
import type { AuthenticatedRequest } from '../types/authenticated-request.js';
import { CorePermissionService } from '../../../infrastructure/security/core-permission.service.js';

/**
 * Rechazos con cuerpo estructurado (HAG-145) para que la interfaz explique qué falta:
 * 403 `CORE_ACCESS_NOT_CONFIGURED` (ruta sin permiso declarado u organización administradora
 * sin configurar), `CORE_ACCESS_DENIED` (no pertenece a la organización administradora) y
 * `PERMISSION_DENIED` con el código del permiso que falta. Core solo lo usan los dueños de la
 * plataforma, así que nombrar el permiso no expone nada a terceros.
 */
function notConfigured(message: string): ForbiddenException {
  return new ForbiddenException({ statusCode: 403, code: 'CORE_ACCESS_NOT_CONFIGURED', message });
}

@Injectable()
export class CoreAccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly permissions: CorePermissionService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const access = this.reflector.getAllAndOverride<CoreAccess>(
      CORE_ACCESS_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!access) throw notConfigured('La ruta no declara el permiso de Core que exige.');

    const user = context.switchToHttp().getRequest<AuthenticatedRequest>().user;
    if (!user) throw new UnauthorizedException('Usuario no autenticado');

    const adminOrganizationId = process.env.CORE_ADMIN_ORGANIZATION_ID?.trim();
    if (!adminOrganizationId) {
      throw notConfigured('La organización administradora de Core no está configurada.');
    }
    if (user.organizationId !== adminOrganizationId) {
      throw new ForbiddenException({
        statusCode: 403,
        code: 'CORE_ACCESS_DENIED',
        message: 'Tu cuenta no pertenece a la organización administradora de Core.',
      });
    }

    if (!(await this.permissions.hasPermission(user, access))) {
      throw new ForbiddenException({
        statusCode: 403,
        code: 'PERMISSION_DENIED',
        permission: access,
        message: `No tienes el permiso ${access}.`,
      });
    }

    return true;
  }
}
