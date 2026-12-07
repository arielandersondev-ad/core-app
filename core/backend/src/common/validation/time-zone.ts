/** true si `value` es una zona horaria IANA que reconoce el runtime (p. ej. America/Lima). */
export function isIanaTimeZone(value: string): boolean {
  if (!value || value !== value.trim()) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}
