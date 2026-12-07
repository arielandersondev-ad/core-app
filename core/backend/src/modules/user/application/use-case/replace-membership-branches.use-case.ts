import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { CorePermissionService } from '../../../auth/infrastructure/security/core-permission.service.js';
import type { AuthenticatedPrincipal } from '../../../auth/application/contracts/authenticated-principal.js';
import type { AuthClientContext } from '../../../auth/application/ports/auth-audit.log.js';
import { UserRepository } from '../../domain/repositories/user.repository.js';
import { MembershipBranchRepository } from '../../domain/repositories/membership-branch.repository.js';
import type { ReplaceMembershipBranchesResult } from '../../domain/entities/membership-branches.js';
import { coreAdminOrganizationId } from '../membership-role-rules.js';
import { ADMIN_MEMBERSHIP_STATUS_PERMISSION } from './change-membership-status.use-case.js';

export type ReplaceMembershipBranchesRequest = {
  organizationId: string;
  targetUserId: string;
  branchIds: readonly string[];
  actor: AuthenticatedPrincipal;
};

/**
 * Reemplaza las sucursales asignadas a la membresía de un usuario (HAG-144). Mismas reglas
 * de quién puede hacerlo que suspender o reactivar (HAG-130). Errores con `code`:
 * 400 `BRANCH_REQUIRED` / `INVALID_BRANCH` / `BRANCH_INACTIVE`, 403 `MEMBERSHIP_CHANGE_SELF` /
 * `MEMBERSHIP_CHANGE_FORBIDDEN`, 404 `MEMBERSHIP_NOT_FOUND`.
 */
@Injectable()
export class ReplaceMembershipBranchesUseCase {
  constructor(
    private readonly users: UserRepository,
    private readonly memberships: MembershipBranchRepository,
    private readonly permissions: CorePermissionService,
  ) {}

  async execute(
    request: ReplaceMembershipBranchesRequest,
    client: AuthClientContext = { ipAddress: null, userAgent: null },
    now = new Date(),
  ): Promise<ReplaceMembershipBranchesResult> {
    const { actor, targetUserId, organizationId } = request;
    if (targetUserId.toLowerCase() === actor.sub.toLowerCase()) {
      throw new ForbiddenException({
        statusCode: 403,
        code: 'MEMBERSHIP_CHANGE_SELF',
        message: 'No puedes cambiar las sucursales de tu propia membresía.',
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

    // Igual que en HAG-130: el acceso de un administrador de Core exige además roles:update.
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

    return this.memberships.replaceMembershipBranches({
      organizationId,
      targetUserId: target.user.id,
      branchIds: [...new Set(request.branchIds.map((id) => id.toLowerCase()))],
      actor: { userId: actor.sub, membershipId: actor.membershipId },
      client,
      now,
    });
  }
}
