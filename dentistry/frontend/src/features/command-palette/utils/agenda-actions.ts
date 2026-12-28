import type { AppointmentDto } from "@/modules/clinic/api/appointments";
import type { HourRange } from "@/modules/clinic/views/agenda/agenda-layout";
import { addDaysIso } from "@/modules/clinic/views/agenda/week";
import { civilDateIn, timeIn, wallTimeToInstant } from "@/shared/time/zoned-time";
import type { AgendaIntent } from "../types/command";

type Schedule = Pick<AppointmentDto, "scheduledStartAt" | "scheduledEndAt">;

export function proposedSchedule(original: Schedule, zone: string, day?: string, time?: string): Schedule | null {
  if (!day && !time) return original;
  const start = original.scheduledStartAt;
  const date = day ?? civilDateIn(start, zone);
  const hour = time ?? timeIn(start, zone);
  const next = wallTimeToInstant(date, hour, zone);
  // Un salto de horario de verano puede normalizar una hora inexistente.
  if (!next || civilDateIn(next, zone) !== date || timeIn(next, zone) !== hour) return null;
  const duration = Date.parse(original.scheduledEndAt) - Date.parse(start);
  return { scheduledStartAt: next, scheduledEndAt: new Date(Date.parse(next) + duration).toISOString() };
}

export function appointmentMatches(row: AppointmentDto, intent: AgendaIntent, now: number, zone: string, time?: string) {
  if (time && timeIn(row.scheduledStartAt, zone) !== time) return false;
  if (intent === "agenda.next") {
    return Date.parse(row.scheduledStartAt) >= now && ["SCHEDULED", "CONFIRMED", "WAITING_ROOM"].includes(row.status);
  }
  if (intent === "appointment.reschedule" || intent === "appointment.cancel") {
    return ["SCHEDULED", "CONFIRMED", "WAITING_ROOM"].includes(row.status);
  }
  return true;
}

// La regla de solapamiento del servidor solo libera las citas canceladas.
export function freeIntervals(rows: AppointmentDto[], date: string, zone: string, range: HourRange, now: number, minimumMinutes = 1) {
  const hour = (n: number) => n === 24
    ? wallTimeToInstant(addDaysIso(date, 1), "00:00", zone)
    : wallTimeToInstant(date, String(n).padStart(2, "0") + ":00", zone);
  const start = hour(range.startHour);
  const end = hour(range.endHour);
  if (!start || !end) return null;
  const limit = Date.parse(end);
  let cursor = Math.max(Date.parse(start), now);
  const gaps: string[] = [];
  function addGap(until: number) {
    const from = Math.ceil(cursor / 60000) * 60000;
    const to = Math.floor(until / 60000) * 60000;
    if (to - from >= minimumMinutes * 60000) {
      gaps.push(timeIn(new Date(from), zone) + " – " + (to === limit && range.endHour === 24 ? "24:00" : timeIn(new Date(to), zone)));
    }
  }
  for (const row of [...rows].sort((a, b) => Date.parse(a.scheduledStartAt) - Date.parse(b.scheduledStartAt))) {
    if (row.status === "CANCELED") continue;
    const from = Date.parse(row.scheduledStartAt);
    if (from >= limit) break;
    addGap(from);
    cursor = Math.max(cursor, Date.parse(row.scheduledEndAt));
  }
  addGap(limit);
  return gaps;
}
