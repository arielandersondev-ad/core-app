import { BadRequestException } from '@nestjs/common';
import {
  exceedsMaxBytes,
  passwordPolicyViolations,
  type PasswordPolicyContext,
  type PasswordPolicyRule,
} from '../domain/password-policy.js';
import type { PasswordHasher } from '../domain/services/password-hasher.js';

export type PasswordPolicyCheck = PasswordPolicyContext & {
  /**
   * Solo en el cambio propio: hash actual para rechazar una contraseña igual a la vigente.
   * Un administrador no la conoce, así que el restablecimiento no lo pasa.
   */
  current?: { passwordHash: string; hasher: PasswordHasher };
};

/** 400 estable `PASSWORD_POLICY`. Nunca incluye la contraseña. */
export function passwordPolicyError(rules: PasswordPolicyRule[]): BadRequestException {
  return new BadRequestException({
    statusCode: 400,
    code: 'PASSWORD_POLICY',
    rules,
    message: 'La contraseña no cumple la política de seguridad.',
  });
}

/** Lanza `PASSWORD_POLICY` con todas las reglas incumplidas. */
export async function assertPasswordPolicy(
  password: string,
  check: PasswordPolicyCheck = {},
): Promise<void> {
  const rules = passwordPolicyViolations(password, check);
  // Por encima de 72 bytes bcrypt truncaría la comparación: no tiene sentido verificarla.
  if (
    check.current &&
    !exceedsMaxBytes(password) &&
    (await check.current.hasher.verify(password, check.current.passwordHash))
  ) {
    rules.push('SAME_AS_CURRENT');
  }
  if (rules.length > 0) throw passwordPolicyError(rules);
}
