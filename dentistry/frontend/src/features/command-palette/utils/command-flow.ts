import type {
  CommandSlotName,
  CommandSlots,
  PatientCandidate,
  ResolvePatientsCriteria,
  ResolvePatientsResult,
} from "@/features/command-palette/types/command";
import type { AppointmentPrefill } from "@/features/global-modals/global-modal-host";
import type { CreateAppointmentRequest } from "@/modules/clinic/api/appointments";
import {
  DEFAULT_APPOINTMENT_DURATION_MINUTES,
  addMinutesToWallTime,
  normalizePrefillDuration,
  normalizePrefillTime,
} from "@/modules/clinic/utils/appointment-prefill";
import { wallTimeToInstant } from "@/shared/time/zoned-time";

/**
 * Decisiones puras de la paleta de comandos (HAG-150): qué hacer con los
 * candidatos de paciente, cuándo mostrar la tarjeta de confirmación y qué se
 * envía al crear la cita. Nada de esto guarda datos por sí mismo.
 */

const CIVIL_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Valor de texto de un slot; vacío o null → undefined. */
export function slotText(slots: CommandSlots, name: CommandSlotName): string | undefined {
  const value = slots[name];
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function slotNumber(slots: CommandSlots, name: CommandSlotName): number | undefined {
  const value = slots[name];
  if (typeof value === "number") return value;
  return typeof value === "string" && /^\d+$/.test(value.trim()) ? Number(value) : undefined;
}

/** Criterios para `GET /patients/resolve`, o null si la orden no nombra a ningún paciente. */
export function patientCriteria(slots: CommandSlots): ResolvePatientsCriteria | null {
  const name = slotText(slots, "patientName");
  const documentNumber = slotText(slots, "documentNumber");
  if (!name && !documentNumber) return null;
  return { ...(name ? { name } : {}), ...(documentNumber ? { documentNumber } : {}) };
}

/** Paciente ya identificado con lo necesario para mostrarlo. */
export type ResolvedPatient = { id: string; label: string; documentNumberMasked: string | null };

export function candidateFullName(candidate: Pick<PatientCandidate, "firstName" | "lastName">): string {
  return `${candidate.firstName} ${candidate.lastName}`.replace(/\s+/g, " ").trim();
}

export function candidateToPatient(candidate: PatientCandidate): ResolvedPatient {
  return { id: candidate.id, label: candidateFullName(candidate), documentNumberMasked: candidate.documentNumberMasked };
}

/** Fecha civil "YYYY-MM-DD" legible: "sábado, 12 de diciembre" o, con año, "4 may 1990". */
export function civilDateLabel(date: string, withYear = false): string {
  const match = CIVIL_DATE.exec(date);
  if (!match) return date;
  const [year, month, day] = match.slice(1).map(Number);
  const value = new Date(Date.UTC(year, month - 1, day));
  const options: Intl.DateTimeFormatOptions = withYear
    ? { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }
    : { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" };
  return new Intl.DateTimeFormat("es-BO", options).format(value);
}

/** Segunda línea de un candidato: CI enmascarado y nacimiento o teléfono enmascarado. */
export function candidateDetail(candidate: PatientCandidate): string {
  const parts = [
    candidate.documentNumberMasked ? `CI ${candidate.documentNumberMasked}` : null,
    candidate.birthDate
      ? `nac. ${civilDateLabel(candidate.birthDate, true)}`
      : candidate.phoneMasked
        ? `tel. ${candidate.phoneMasked}`
        : null,
  ].filter((part): part is string => Boolean(part));
  return parts.join(" · ") || "Sin documento ni teléfono";
}

export type CandidateDecision =
  | { kind: "not-found" }
  | { kind: "resolved"; patient: ResolvedPatient }
  | { kind: "choose"; candidates: PatientCandidate[]; hasMore: boolean };

/** 0 candidatos → no encontrado; 1 → se continúa; varios (o uno con más resultados) → elegir. */
export function decideCandidates(result: ResolvePatientsResult): CandidateDecision {
  const candidates = Array.isArray(result.candidates) ? result.candidates : [];
  if (candidates.length === 0) return { kind: "not-found" };
  if (candidates.length === 1 && !result.hasMore) return { kind: "resolved", patient: candidateToPatient(candidates[0]) };
  return { kind: "choose", candidates, hasMore: Boolean(result.hasMore) };
}

/** Lo que se muestra y se envía al confirmar una cita desde la paleta. */
export type AppointmentDraft = {
  patientId: string;
  patientLabel: string;
  documentNumberMasked: string | null;
  /** Fecha civil y horas de pared en la zona de la sucursal activa. */
  date: string;
  time: string;
  endTime: string;
  durationMinutes: number;
  practitionerMembershipId?: string;
  practitionerLabel?: string;
  /** Profesional dictado que no se pudo identificar con certeza. */
  unmatchedPractitionerName?: string;
  reason?: string;
};

export type AppointmentPlan =
  | { kind: "confirm"; draft: AppointmentDraft }
  | { kind: "modal"; prefill: AppointmentPrefill };

/**
 * Con paciente, fecha y hora válidas se muestra la tarjeta de confirmación; si
 * falta algo, se abre el alta de cita con lo que haya.
 */
export function planAppointment(
  slots: CommandSlots,
  patient: ResolvedPatient | null,
  practitioner: { membershipId: string; displayName: string } | null,
): AppointmentPlan {
  const date = slotText(slots, "date");
  const time = normalizePrefillTime(slotText(slots, "time"));
  const durationMinutes = normalizePrefillDuration(slotNumber(slots, "durationMinutes"));
  const reason = slotText(slots, "reason");
  const spokenPractitioner = slotText(slots, "practitionerName");
  if (!patient || !date || !CIVIL_DATE.test(date) || !time) {
    return {
      kind: "modal",
      prefill: {
        ...(patient ? { patientId: patient.id, patientLabel: patient.label } : {}),
        ...(date ? { date } : {}),
        ...(time ? { time } : {}),
        ...(durationMinutes ? { durationMinutes } : {}),
        ...(reason ? { reason } : {}),
        ...(practitioner ? { practitionerMembershipId: practitioner.membershipId } : {}),
      },
    };
  }
  const duration = durationMinutes ?? DEFAULT_APPOINTMENT_DURATION_MINUTES;
  return {
    kind: "confirm",
    draft: {
      patientId: patient.id,
      patientLabel: patient.label,
      documentNumberMasked: patient.documentNumberMasked,
      date,
      time,
      endTime: addMinutesToWallTime(time, duration),
      durationMinutes: duration,
      ...(practitioner
        ? { practitionerMembershipId: practitioner.membershipId, practitionerLabel: practitioner.displayName }
        : spokenPractitioner
          ? { unmatchedPractitionerName: spokenPractitioner }
          : {}),
      ...(reason ? { reason } : {}),
    },
  };
}

/** "Editar…": el alta de cita con los mismos datos de la tarjeta. */
export function draftToPrefill(draft: AppointmentDraft): AppointmentPrefill {
  return {
    patientId: draft.patientId,
    patientLabel: draft.patientLabel,
    date: draft.date,
    time: draft.time,
    durationMinutes: draft.durationMinutes,
    ...(draft.reason ? { reason: draft.reason } : {}),
    ...(draft.practitionerMembershipId ? { practitionerMembershipId: draft.practitionerMembershipId } : {}),
  };
}

/**
 * Mismo cuerpo que envía CreateAppointmentModal: inicio y fin en la zona de la
 * sucursal. null si la hora no es válida (p. ej. la cita cruzaría medianoche).
 */
export function buildAppointmentRequest(
  draft: AppointmentDraft,
  branchId: string,
  timeZone: string,
): CreateAppointmentRequest | null {
  const scheduledStartAt = wallTimeToInstant(draft.date, draft.time, timeZone);
  const scheduledEndAt = wallTimeToInstant(draft.date, draft.endTime, timeZone);
  if (!branchId || !scheduledStartAt || !scheduledEndAt) return null;
  return {
    branchId,
    patientId: draft.patientId,
    practitionerMembershipId: draft.practitionerMembershipId || undefined,
    scheduledStartAt,
    scheduledEndAt,
    reason: draft.reason?.trim() || undefined,
  };
}
