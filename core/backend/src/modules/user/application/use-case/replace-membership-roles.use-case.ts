import { Injectable } from '@nestjs/common';
import type {
  ReplaceMembershipRolesInput,
  ReplaceMembershipRolesResult,
} from '../../domain/entities/membership-roles.js';
import { MembershipRoleRepository } from '../../domain/repositories/membership-role.repository.js';

/**
 * Reemplaza los roles de una membresía. Core relee los permisos de la base en cada petición;
 * Dentistry los lleva en el token, así que el afectado los recibe al renovar su sesión o al
 * volver a iniciar sesión.
 */
@Injectable()
export class ReplaceMembershipRolesUseCase {
  constructor(private readonly membershipRoles: MembershipRoleRepository) {}

  execute(input: ReplaceMembershipRolesInput): Promise<ReplaceMembershipRolesResult> {
    return this.membershipRoles.replaceMembershipRoles({
      ...input,
      roleIds: [...new Set(input.roleIds)],
    });
  }
}
