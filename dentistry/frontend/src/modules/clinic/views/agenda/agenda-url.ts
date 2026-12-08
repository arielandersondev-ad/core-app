/**
 * Parámetros de URL de la agenda (HAG-153): `/agenda?date=YYYY-MM-DD&practitioner=<membershipId>`
 * abre el día y el profesional indicados. Valores inválidos se ignoran: sin
 * fecha se muestra hoy y sin profesional se usa la preferencia guardada.
 */
export const AGENDA_URL_PARAMS = { date: "date", practitioner: "practitioner" } as const;

export type AgendaUrlState = { date?: string; practitionerMembershipId?: string };

type SearchParamValue = string | string[] | undefined;

const CIVIL_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
/** Identificador de membresía: sin espacios ni caracteres de URL. */
const MEMBERSHIP_ID = /^[A-Za-z0-9_-]{1,64}$/;

const first = (value: SearchParamValue) => (Array.isArray(value) ? value[0] : value);

/** Fecha civil existente ("2026-02-30" no lo es). */
export function validAgendaDate(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const match = CIVIL_DATE.exec(value.trim());
  if (!match) return undefined;
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
    ? match[0]
    : undefined;
}

export function validMembershipId(value: unknown): string | undefined {
  return typeof value === "string" && MEMBERSHIP_ID.test(value.trim()) ? value.trim() : undefined;
}

export function parseAgendaSearchParams(searchParams: Record<string, SearchParamValue>): AgendaUrlState {
  const date = validAgendaDate(first(searchParams[AGENDA_URL_PARAMS.date]));
  const practitionerMembershipId = validMembershipId(first(searchParams[AGENDA_URL_PARAMS.practitioner]));
  return { ...(date ? { date } : {}), ...(practitionerMembershipId ? { practitionerMembershipId } : {}) };
}

export function agendaHref(state: AgendaUrlState): string {
  const params = new URLSearchParams();
  const date = validAgendaDate(state.date);
  const practitioner = validMembershipId(state.practitionerMembershipId);
  if (date) params.set(AGENDA_URL_PARAMS.date, date);
  if (practitioner) params.set(AGENDA_URL_PARAMS.practitioner, practitioner);
  const query = params.toString();
  return query ? `/agenda?${query}` : "/agenda";
}
