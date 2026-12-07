/** Fechas civiles `YYYY-MM-DD` (sin zona) para la paleta de comandos. */

const CIVIL_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const WEEKDAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const SHORT_WEEKDAYS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const SHORT_MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic'];

function toUtc(date: string): Date | null {
  const match = CIVIL_DATE.exec(date);
  if (!match) return null;
  const [year, month, day] = match.slice(1).map(Number);
  const value = new Date(Date.UTC(year, month - 1, day));
  return value.getUTCFullYear() === year && value.getUTCMonth() === month - 1 && value.getUTCDate() === day
    ? value
    : null;
}

/** true si es `YYYY-MM-DD` y existe en el calendario (rechaza 2026-02-30). */
export function isValidCivilDate(date: string): boolean {
  return toUtc(date) !== null;
}

export function addDays(date: string, days: number): string {
  const value = toUtc(date);
  if (!value) throw new Error('Fecha civil inválida');
  return new Date(value.getTime() + days * 86_400_000).toISOString().slice(0, 10);
}

/** "lunes", "martes"…; cadena vacía si la fecha es inválida. */
export function weekdayName(date: string): string {
  const value = toUtc(date);
  return value ? WEEKDAYS[value.getUTCDay()] : '';
}

/** "vie 12 dic"; con `withYear`, "4 may 1990". */
export function shortDateLabel(date: string, withYear = false): string {
  const value = toUtc(date);
  if (!value) return date;
  const dayMonth = `${value.getUTCDate()} ${SHORT_MONTHS[value.getUTCMonth()]}`;
  return withYear
    ? `${dayMonth} ${value.getUTCFullYear()}`
    : `${SHORT_WEEKDAYS[value.getUTCDay()]} ${dayMonth}`;
}
