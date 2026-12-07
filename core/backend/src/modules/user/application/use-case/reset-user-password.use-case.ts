import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { CorePermissionService } from '../../../auth/infrastructure/security/core-permission.service.js';
import type { AuthenticatedPrincipal } from '../../../auth/application/contracts/authenticated-principal.js';
import type { AuthClientContext } from '../../../auth/application/ports/auth-audit.log.js';
import {
  PASSWORD_AUDIT_ACTIONS,
  PasswordChangeRepository,
} from '../../../auth/application/ports/password-change.repository.js';
import { UserRepository } from '../../domain/repositories/user.repository.js';
import { PasswordHasher } from '../../domain/services/password-hasher.js';
import { assertPasswordPolicy } from '../password-policy.js';
import { coreAdminOrganizationId } from '../membership-role-rules.js';

/** Permiso de Core para restablecer la contraseña de otra persona. */
export const PASSWORD_RESET_PERMISSION = 'users:password:reset';
/**
 * Permiso adicional para restablecer la de alguien de la organización administradora:
 * un administrador con menos permisos no puede tomar la cuenta de otro con más.
 */
export const ADMIN_PASSWORD_RESET_PERMISSION = 'roles:update';

export type ResetUserPasswordInput = {
  targetUserId: string;
  newPassword: string;
  actor: AuthenticatedPrincipal;
};

function userNotFound(): NotFoundException {
  return new NotFoundException({
    statusCode: 404,
    code: 'USER_NOT_FOUND',
    message: 'Usuario no encontrado.',
  });
}

/**
 * Restablece la contraseña de otro usuario desde Core (HAG-122). Es la vía de recuperación:
 * no hay enlace por correo. Revoca todas las sesiones del afectado; la del actor no se toca.
 */
@Injectable()
export class ResetUserPasswordUseCase {
  constructor(
    private readonly users: UserRepository,
    private readonly passwordHasher: PasswordHasher,
    private readonly passwordChanges: PasswordChangeRepository,
    private readonly permissions: CorePermissionService,
  ) {}

  async execute(
    input: ResetUserPasswordInput,
    client: AuthClientContext = { ipAddress: null, userAgent: null },
    now = new Date(),
  ): Promise<void> {
    const { actor, targetUserId } = input;
    // Sin esto se podría cambiar la propia contraseña sin conocer la actual.
    if (targetUserId.toLowerCase() === actor.sub.toLowerCase()) {
      throw new ForbiddenException({
        statusCode: 403,
        code: 'PASSWORD_RESET_SELF',
        message: 'No puedes restablecer tu propia contraseña desde aquí.',
      });
    }

    const target = await this.users.findUserWithOrganizations(targetUserId);
    if (!target) throw userNotFound();

    const adminOrganizationId = coreAdminOrganizationId();
    if (
      adminOrganizationId !== null &&
      target.organizationIds.includes(adminOrganizationId) &&
      !(await this.permissions.hasPermission(actor, ADMIN_PASSWORD_RESET_PERMISSION))
    ) {
      throw new ForbiddenException({
        statusCode: 403,
        code: 'PASSWORD_RESET_FORBIDDEN',
        message: 'No tienes permisos para restablecer la contraseña de un administrador de Core.',
      });
    }

    // Sin SAME_AS_CURRENT: el administrador no conoce la contraseña actual.
    await assertPasswordPolicy(input.newPassword, { email: target.user.email });

    const passwordHash = await this.passwordHasher.hash(input.newPassword);
    const changed = await this.passwordChanges.replacePassword({
      userId: target.user.id,
      passwordHash,
      changedAt: now,
      audit: {
        action: PASSWORD_AUDIT_ACTIONS.reset,
        userId: actor.sub,
        organizationId: actor.organizationId,
        actorMembershipId: actor.membershipId,
        branchId: null,
        client,
        metadata: { method: 'ADMIN', targetUserId: target.user.id },
      },
    });
    // Usuario sin credencial (o borrada): mismo 404 genérico.
    if (!changed) throw userNotFound();
  }
}
