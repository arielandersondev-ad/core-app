import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { CorePermissionService } from '../../../../auth/infrastructure/security/core-permission.service.js';
import type { AuthenticatedRequest } from '../../../../auth/presentation/http/types/authenticated-request.js';
import {
  coreAdminOrganizationId,
  ORGANIZATION_ROLE_MANAGER_PERMISSION,
  PLATFORM_ROLE_MANAGER_PERMISSION,
} from '../../../application/membership-role-rules.js';
import type { RoleAssignmentScope } from '../../../domain/entities/membership-roles.js';

export type MembershipRoleRequest = AuthenticatedRequest & {
  roleAssignmentScope?: RoleAssignmentScope;
};

/**
 * Deja pasar a dos actores:
 * - Core: miembro de la organización administradora con `users:update`, sobre cualquier organización.
 * - Propietario: con `users:roles:assign:organization`, solo sobre su propia organización y
 *   nunca sobre la administradora (sus roles dan acceso a la plataforma).
 * Los permisos se leen de la base, no del token, como en el resto de guards de Core.
 */
@Injectable()
export class MembershipRoleAccessGuard implements CanActivate {
  constructor(private readonly permissions: CorePermissionService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<MembershipRoleRequest>();
    const principal = request.user;
    if (!principal) throw new UnauthorizedException('Usuario no autenticado');

    const organizationId = request.params['organizationId'];
    const adminOrganizationId = coreAdminOrganizationId();

    if (
      adminOrganizationId !== null &&
      principal.organizationId === adminOrganizationId &&
      (await this.permissions.hasPermission(principal, PLATFORM_ROLE_MANAGER_PERMISSION))
    ) {
      request.roleAssignmentScope = 'platform';
      return true;
    }

    if (
      organizationId === principal.organizationId &&
      organizationId !== adminOrganizationId &&
      (await this.permissions.hasPermission(principal, ORGANIZATION_ROLE_MANAGER_PERMISSION))
    ) {
      request.roleAssignmentScope = 'organization';
      return true;
    }

    throw new ForbiddenException({
      statusCode: 403,
      code: 'ROLE_ASSIGNMENT_FORBIDDEN',
      message: 'No tiene permisos para cambiar los roles de esta organización.',
    });
  }
}
