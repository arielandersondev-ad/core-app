/**
 * Política de contraseña (misma que Core, que vuelve a validar). Aquí solo es ayuda visual.
 */
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_BYTES = 72;

export type PasswordFormValues = { current: string; next: string; confirm: string };
export type PasswordFormErrors = Partial<Record<keyof PasswordFormValues, string>>;

export function passwordByteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

export function validatePasswordChange({ current, next, confirm }: PasswordFormValues): PasswordFormErrors {
  const errors: PasswordFormErrors = {};
  if (!current) errors.current = "Ingresa tu contraseña actual.";
  if (!next) errors.next = "Ingresa la contraseña nueva.";
  else if ([...next].length < PASSWORD_MIN_LENGTH) errors.next = "La contraseña nueva debe tener al menos 8 caracteres.";
  else if (passwordByteLength(next) > PASSWORD_MAX_BYTES) errors.next = "La contraseña nueva es demasiado larga (máximo 72 bytes).";
  else if (!/\p{Lu}/u.test(next)) errors.next = "La contraseña nueva debe incluir al menos una mayúscula.";
  else if (!/\d/.test(next)) errors.next = "La contraseña nueva debe incluir al menos un número.";
  else if (next === current) errors.next = "La contraseña nueva debe ser distinta de la actual.";
  if (!errors.next && next && confirm !== next) errors.confirm = "La confirmación no coincide con la contraseña nueva.";
  return errors;
}
