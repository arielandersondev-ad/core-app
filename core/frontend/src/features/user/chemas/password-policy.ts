/**
 * Copia de la política de contraseña del backend (core/backend/src/modules/user/domain/
 * password-policy.ts, HAG-120). Solo es una ayuda visual: el backend vuelve a validar y
 * responde 400 PASSWORD_POLICY con las reglas incumplidas.
 */

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_BYTES = 72;
const MIN_EMAIL_LOCAL_PART_LENGTH = 3;

export type PasswordPolicyRule =
  | 'MIN_LENGTH'
  | 'MAX_BYTES'
  | 'UPPERCASE'
  | 'DIGIT'
  | 'CONTAINS_EMAIL'
  | 'SAME_AS_CURRENT';

export const PASSWORD_RULE_LABELS: Record<PasswordPolicyRule, string> = {
  MIN_LENGTH: `Al menos ${PASSWORD_MIN_LENGTH} caracteres`,
  MAX_BYTES: 'No más de 72 bytes (unos 72 caracteres sin tildes ni emojis)',
  UPPERCASE: 'Una letra mayúscula',
  DIGIT: 'Un número',
  CONTAINS_EMAIL: 'No contener el correo del usuario',
  SAME_AS_CURRENT: 'Distinta de la contraseña actual',
};

/** Reglas que se pueden comprobar en el navegador, en el orden en que se muestran. */
export const CLIENT_PASSWORD_RULES: readonly PasswordPolicyRule[] = [
  'MIN_LENGTH',
  'MAX_BYTES',
  'UPPERCASE',
  'DIGIT',
  'CONTAINS_EMAIL',
];

export function passwordPolicyViolations(password: string, email?: string | null): PasswordPolicyRule[] {
  const rules: PasswordPolicyRule[] = [];
  if ([...password].length < PASSWORD_MIN_LENGTH) rules.push('MIN_LENGTH');
  if (new TextEncoder().encode(password).length > PASSWORD_MAX_BYTES) rules.push('MAX_BYTES');
  if (!/\p{Lu}/u.test(password)) rules.push('UPPERCASE');
  if (!/[0-9]/.test(password)) rules.push('DIGIT');
  if (containsEmail(password, email)) rules.push('CONTAINS_EMAIL');
  return rules;
}

function containsEmail(password: string, email: string | null | undefined): boolean {
  const normalizedEmail = email?.trim().toLowerCase();
  if (!normalizedEmail) return false;
  const candidate = password.toLowerCase();
  if (candidate.includes(normalizedEmail)) return true;
  const localPart = normalizedEmail.split('@')[0] ?? '';
  return localPart.length >= MIN_EMAIL_LOCAL_PART_LENGTH && candidate.includes(localPart);
}

/** Mensaje para un 400 PASSWORD_POLICY a partir de sus `rules`. */
export function passwordPolicyMessage(rules: unknown): string {
  const known = Array.isArray(rules)
    ? rules.filter((rule): rule is PasswordPolicyRule => typeof rule === 'string' && rule in PASSWORD_RULE_LABELS)
    : [];
  if (known.length === 0) return 'La contraseña no cumple la política de seguridad.';
  return `La contraseña no cumple: ${known.map((rule) => PASSWORD_RULE_LABELS[rule].toLowerCase()).join('; ')}.`;
}
