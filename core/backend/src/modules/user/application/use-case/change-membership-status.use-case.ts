import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { CorePermissionService } from '../../../auth/infrastructure/security/core-permission.service.js';
import type { AuthenticatedPrincipal } from '../../../auth/application/contracts/authenticated-principal.js';
import type { AuthClientContext } from '../../../auth/application/ports/auth-audit.log.js';
import { UserRepository } from '../../domain/repositories/user.repository.js';
import { MembershipStatusRepository } from '../../domain/repositories/membership-status.repository.js';
import type {
  ChangeMembershipStatusResult,
  MembershipStatusAction,
} from '../../domain/entities/membership-status.js';
import { coreAdminOrganizationId } from '../membership-role-rules.js';

/** Permiso de Core para suspender, reactivar y dar de baja membresías. */
export const MEMBERSHIP_STATUS_PERMISSION = 'users:update';
/** Permiso adicional cuando el afectado pertenece a la organización administradora. */
export const ADMIN_MEMBERSHIP_STATUS_PERMISSION = 'roles:update';

export type ChangeMembershipStatusRequest = {
  action: MembershipStatusAction;
  organizationId: string;
  targetUserId: string;
  reason?: string | null;
  actor: AuthenticatedPrincipal;
};

/**
 * Suspende, reactiva o da de baja la membresía de un usuario en una organización (HAG-130).
 * Errores con `code`: 403 `MEMBERSHIP_CHANGE_SELF` / `MEMBERSHIP_CHANGE_FORBIDDEN`,
 * 404 `MEMBERSHIP_NOT_FOUND`, 409 `LAST_ORGANIZATION_OWNER` / `MEMBERSHIP_STATUS_CONFLICT` /
 * `USER_HAS_ACTIVE_MEMBERSHIP`.
 */
@Injectable()
export class ChangeMembershipStatusUseCase {
  constructor(
    private readonly users: UserRepository,
    private readonly memberships: MembershipStatusRepository,
    private readonly permissions: CorePermissionService,
  ) {}

  /** El repositorio valida actor y destino en la transacción, sin buscar usuarios fuera de la clínica. */
  executeForTeam(
    actor: AuthenticatedPrincipal, targetUserId: string, action: 'suspend' | 'reactivate', client: AuthClientContext,
  ): Promise<ChangeMembershipStatusResult> {
    return this.memberships.changeMembershipStatus({
      action, targetUserId, client, now: new Date(), reason: null,
      team: actor,
      organizationId: actor.organizationId,
      actor: { userId: actor.sub, membershipId: actor.membershipId, organizationId: actor.organizationId },
    });
  }

  async execute(
    request: ChangeMembershipStatusRequest,
    client: AuthClientContext = { ipAddress: null, userAgent: null },
    now = new Date(),
  ): Promise<ChangeMembershipStatusResult> {
    const { actor, targetUserId, organizationId } = request;
    if (targetUserId.toLowerCase() === actor.sub.toLowerCase()) {
      throw new ForbiddenException({
        statusCode: 403,
        code: 'MEMBERSHIP_CHANGE_SELF',
        message: 'No puedes cambiar el estado de tu propia membresía.',
      });
    }

    const target = await this.users.findUserWithOrganizations(targetUserId);
    if (!target || !target.organizationIds.includes(organizationId)) {
      throw new NotFoundException({
        statusCode: 404,
        code: 'MEMBERSHIP_NOT_FOUND',
        message: 'El usuario no pertenece a la organización.',
      });
    }

    // Un administrador de Core con menos permisos no puede quitar el acceso a otro con más.
    const adminOrganizationId = coreAdminOrganizationId();
    if (
      adminOrganizationId !== null &&
      target.organizationIds.includes(adminOrganizationId) &&
      !(await this.permissions.hasPermission(actor, ADMIN_MEMBERSHIP_STATUS_PERMISSION))
    ) {
      throw new ForbiddenException({
        statusCode: 403,
        code: 'MEMBERSHIP_CHANGE_FORBIDDEN',
        message: 'Para cambiar el acceso de un administrador de Core necesitas además permiso para editar roles.',
      });
    }

    return this.memberships.changeMembershipStatus({
      action: request.action,
      organizationId,
      targetUserId: target.user.id,
      reason: request.reason ?? null,
      actor: {
        userId: actor.sub,
        membershipId: actor.membershipId,
        organizationId: actor.organizationId,
      },
      client,
      now,
    });
  }
}
