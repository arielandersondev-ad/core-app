/**
 * Política de contraseña (HAG-120). Es la única fuente de verdad: la usan la creación de
 * usuarios, el cambio propio y el restablecimiento por un administrador. La validación del
 * frontend solo es una ayuda visual.
 */

export const PASSWORD_MIN_LENGTH = 8;
/** bcrypt ignora todo lo que pase de 72 bytes: se limita en bytes UTF-8, no en caracteres. */
export const PASSWORD_MAX_BYTES = 72;
/**
 * La parte local del correo solo se busca si tiene al menos esta longitud: con una parte
 * local de una o dos letras se rechazarían casi todas las contraseñas.
 */
const MIN_EMAIL_LOCAL_PART_LENGTH = 3;

/** Códigos estables de las reglas incumplidas. El frontend los traduce a mensajes. */
export type PasswordPolicyRule =
  | 'MIN_LENGTH'
  | 'MAX_BYTES'
  | 'UPPERCASE'
  | 'DIGIT'
  | 'CONTAINS_EMAIL'
  | 'SAME_AS_CURRENT';

export type PasswordPolicyContext = {
  /** Correo del usuario, si se conoce. */
  email?: string | null;
};

/** Reglas que no dependen de la contraseña actual, en un orden estable. */
export function passwordPolicyViolations(
  password: string,
  context: PasswordPolicyContext = {},
): PasswordPolicyRule[] {
  const rules: PasswordPolicyRule[] = [];
  if ([...password].length < PASSWORD_MIN_LENGTH) rules.push('MIN_LENGTH');
  if (exceedsMaxBytes(password)) rules.push('MAX_BYTES');
  if (!/\p{Lu}/u.test(password)) rules.push('UPPERCASE');
  if (!/[0-9]/.test(password)) rules.push('DIGIT');
  if (containsEmail(password, context.email)) rules.push('CONTAINS_EMAIL');
  return rules;
}

export function exceedsMaxBytes(password: string): boolean {
  return Buffer.byteLength(password, 'utf8') > PASSWORD_MAX_BYTES;
}

function containsEmail(password: string, email: string | null | undefined): boolean {
  const normalizedEmail = email?.trim().toLowerCase();
  if (!normalizedEmail) return false;
  const candidate = password.toLowerCase();
  if (candidate.includes(normalizedEmail)) return true;
  const localPart = normalizedEmail.split('@')[0] ?? '';
  return localPart.length >= MIN_EMAIL_LOCAL_PART_LENGTH && candidate.includes(localPart);
}
