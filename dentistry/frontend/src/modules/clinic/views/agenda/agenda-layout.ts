/**
 * Geometría de la grilla horaria de la agenda: rango de horas visible (una sola fuente),
 * y carriles para que las citas simultáneas no se dibujen encimadas.
 */

/** Horas enteras: la grilla muestra desde `startHour`:00 hasta `endHour`:00 (exclusiva). */
export type HourRange = { startHour: number; endHour: number };

export const DEFAULT_HOUR_RANGE: HourRange = { startHour: 8, endHour: 20 };
/** Alto en píxeles de cada hora de la grilla. */
export const HOUR_ROW_PX = 96; // 30 minutos dejan 44 px de objetivo táctil y 4 px de separación.
/** Duración mínima con la que se dibuja una cita (y se reparte en carriles). */
export const MIN_SPAN_MINUTES = 30;

type Timed = { id: string; startTime: string; endTime: string };

function toMinutes(time: string): number {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

/** Inicio y fin de una cita en minutos del día; una que cruza la medianoche termina a las 24:00. */
export function appointmentSpan(apt: Pick<Timed, "startTime" | "endTime">): { start: number; end: number } {
  const start = toMinutes(apt.startTime);
  const rawEnd = toMinutes(apt.endTime);
  const end = rawEnd > start ? rawEnd : rawEnd === start ? start + MIN_SPAN_MINUTES : 24 * 60;
  return { start, end: Math.max(end, start + MIN_SPAN_MINUTES) };
}

/** Un rango válido (horas enteras, inicio < fin, dentro del día) o el predeterminado. */
export function normalizeHourRange(value: unknown): HourRange {
  const candidate = value as Partial<HourRange> | null | undefined;
  const { startHour, endHour } = candidate ?? {};
  if (
    Number.isInteger(startHour) && Number.isInteger(endHour) &&
    (startHour as number) >= 0 && (endHour as number) <= 24 && (startHour as number) < (endHour as number)
  ) {
    return { startHour: startHour as number, endHour: endHour as number };
  }
  return DEFAULT_HOUR_RANGE;
}

/** El rango preferido, ampliado solo lo necesario para que quepa cada cita dada. */
export function resolveHourRange(preferred: HourRange, appointments: readonly Pick<Timed, "startTime" | "endTime">[]): HourRange {
  let { startHour, endHour } = normalizeHourRange(preferred);
  for (const apt of appointments) {
    const { start, end } = appointmentSpan(apt);
    startHour = Math.min(startHour, Math.floor(start / 60));
    endHour = Math.max(endHour, Math.min(24, Math.ceil(end / 60)));
  }
  return { startHour, endHour };
}

/** Etiquetas `HH:00` de cada fila de la grilla. */
export function hourLabels(range: HourRange): string[] {
  return Array.from({ length: range.endHour - range.startHour }, (_, index) => `${String(range.startHour + index).padStart(2, "0")}:00`);
}

/** Distancia desde el borde superior de la grilla, en píxeles, de un minuto del día. */
export function offsetPx(minutes: number, range: HourRange): number {
  return ((minutes - range.startHour * 60) / 60) * HOUR_ROW_PX;
}

/** Un bloque de 30 minutos cerca de medianoche también necesita caber en el scroll principal. */
export function gridHeightPx(range: HourRange, appointments: readonly Timed[]): number {
  const end = appointments.reduce((latest, apt) => Math.max(latest, appointmentSpan(apt).end), range.endHour * 60);
  return offsetPx(end, range);
}

export type Lane = { lane: number; lanes: number };

/**
 * Reparte en carriles las citas que se solapan: cada grupo de citas encadenadas por solape
 * comparte el mismo número de carriles y cada cita ocupa el primero libre.
 */
export function assignLanes(appointments: readonly Timed[]): Map<string, Lane> {
  const items = appointments
    .map((apt) => ({ id: apt.id, ...appointmentSpan(apt) }))
    .sort((a, b) => a.start - b.start || b.end - a.end || a.id.localeCompare(b.id));
  const result = new Map<string, Lane>();
  let cluster: { id: string; lane: number }[] = [];
  let laneEnds: number[] = [];
  const flush = () => {
    for (const member of cluster) result.set(member.id, { lane: member.lane, lanes: laneEnds.length });
    cluster = [];
    laneEnds = [];
  };
  let clusterEnd = -1;
  for (const item of items) {
    if (cluster.length > 0 && item.start >= clusterEnd) flush();
    let lane = laneEnds.findIndex((end) => end <= item.start);
    if (lane === -1) lane = laneEnds.length;
    laneEnds[lane] = item.end;
    cluster.push({ id: item.id, lane });
    clusterEnd = cluster.length === 1 ? item.end : Math.max(clusterEnd, item.end);
  }
  flush();
  return result;
}
