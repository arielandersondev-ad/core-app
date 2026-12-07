/** Duración por defecto de una cita nueva; el fin se puede ajustar a mano. */
export const DEFAULT_APPOINTMENT_DURATION_MINUTES = 30;

const WALL_TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const MINUTES_PER_DAY = 24 * 60;

/** Hora de pared "HH:mm" válida, o undefined para conservar la hora del formulario. */
export function normalizePrefillTime(value?: string | null): string | undefined {
  const time = value?.trim();
  return time && WALL_TIME_PATTERN.test(time) ? time : undefined;
}

/** Minutos enteros positivos dentro de un día, o undefined para usar la duración por defecto. */
export function normalizePrefillDuration(value?: number | null): number | undefined {
  if (typeof value !== "number" || !Number.isInteger(value)) return undefined;
  return value > 0 && value < MINUTES_PER_DAY ? value : undefined;
}

/**
 * Suma minutos a una hora de pared "HH:mm". Si pasa de medianoche devuelve
 * "24:xx" o más, que `wallTimeToInstant` rechaza: la cita no cruza de día.
 */
export function addMinutesToWallTime(start: string, minutes: number): string {
  if (!start) return "";
  const [hours, mins] = start.split(":").map(Number);
  const total = hours * 60 + mins + minutes;
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}
