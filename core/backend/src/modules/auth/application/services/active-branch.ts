import { ForbiddenException } from '@nestjs/common';
import type { UserAuthRecord } from '../../../user/domain/entities/user.entity.js';

/** Permiso que permite elegir otra sucursal asignada distinta de la primera (HAG-103). */
export const BRANCH_SWITCH_PERMISSION = 'dentistry:branches:switch';

/**
 * Sucursal pedida para la sesión de Dentistry.
 * - `strict: false` (login/refresh): preferencia; si no es válida se usa la primera sin error.
 * - `strict: true` (cambio explícito): si no es válida se rechaza con un código estable.
 */
export type BranchPreference = {
  branchId: string;
  strict: boolean;
  /**
   * Usuario que dejó la preferencia (HAG-116). Si viene y no es el de la sesión, la
   * preferencia se ignora: el navegador puede estar compartido.
   */
  userId?: string;
};

/**
 * Última sucursal usada que manda el BFF de Dentistry. Solo se acepta con su dueño:
 * sin `userId` no hay forma de saber si pertenece a quien entra.
 */
export function lastUsedBranch(
  branchId: string | undefined,
  userId: string | undefined,
): BranchPreference | null {
  return branchId && userId ? { branchId, strict: false, userId } : null;
}

export function canSwitchBranch(record: Pick<UserAuthRecord, 'permissions'>): boolean {
  return record.permissions.includes(BRANCH_SWITCH_PERMISSION);
}

/**
 * Un usuario trabaja en una sola sucursal a la vez. `record.branchIds` viene ordenado
 * (asignación vigente más antigua primero) y solo contiene sucursales activas de su
 * organización, así que la validación se reduce a pertenecer a esa lista.
 * Devuelve la lista de un elemento (o vacía si no tiene sucursales) que viaja en el token.
 */
export function selectActiveBranch(
  record: Pick<UserAuthRecord, 'branchIds' | 'permissions' | 'user'>,
  requested?: BranchPreference | null,
): string[] {
  const preference =
    requested?.userId !== undefined && requested.userId !== record.user.id ? null : requested;
  const first = record.branchIds[0];
  if (!first) {
    if (preference?.strict) throw branchNotAssigned();
    return [];
  }
  if (!preference || preference.branchId === first) return [first];

  if (!record.branchIds.includes(preference.branchId)) {
    if (preference.strict) throw branchNotAssigned();
    return [first];
  }
  if (!canSwitchBranch(record)) {
    if (preference.strict) {
      throw new ForbiddenException({
        statusCode: 403,
        code: 'BRANCH_SWITCH_FORBIDDEN',
        message: 'No tienes permiso para cambiar de sucursal.',
      });
    }
    return [first];
  }
  return [preference.branchId];
}

function branchNotAssigned(): ForbiddenException {
  return new ForbiddenException({
    statusCode: 403,
    code: 'BRANCH_NOT_ASSIGNED',
    message: 'La sucursal no está asignada a tu cuenta o no está activa.',
  });
}
