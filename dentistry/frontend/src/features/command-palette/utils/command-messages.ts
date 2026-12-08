import { ApiError } from "@/infrastructure/http/api-error";
import { isModuleNotInPlanError, moduleNotInPlanMessage } from "@/shared/plan/module-not-in-plan";

export const COMMAND_MESSAGES = {
  notAllowed: "No tienes acciones disponibles por comando.",
  rateLimited: "Demasiadas órdenes seguidas, espera un momento.",
  unavailable: "Los comandos no están disponibles ahora.",
  busy: "El servicio de IA está saturado, inténtalo en unos segundos.",
  interpretationFailed: "No pude interpretar la orden. Inténtalo de nuevo.",
  resolveForbidden: "No tienes permiso para buscar pacientes.",
  resolveFailed: "No pude buscar al paciente. Inténtalo de nuevo.",
  patientRequired: "Dime el nombre o el CI del paciente.",
  createPatientForbidden: "No tienes permiso para registrar pacientes.",
  createAppointmentForbidden: "No tienes permiso para agendar citas.",
  createEncounterForbidden: "No tienes permiso para registrar atenciones.",
  registerPaymentForbidden: "No tienes permiso para registrar pagos.",
  invalidSchedule: "La fecha u hora de la cita no es válida. Usa «Editar…» para corregirla.",
  appointmentFailed: "No se pudo agendar la cita. Inténtalo nuevamente.",
  moreCandidates: "Hay más resultados, añade el apellido o el CI",
} as const;

/** Ejemplos que se muestran cuando la orden no corresponde a ninguna acción. */
export const COMMAND_EXAMPLES = [
  "Cita para Juan Pérez mañana a las 10",
  "Cuenta de María López",
  "Historia clínica de Ana",
  "Registrar paciente Ana Rojas CI 9167738",
] as const;

/**
 * Error de `POST /commands/interpret` → texto para el usuario. MODULE_NOT_IN_PLAN
 * (HAG-155: sesión desactualizada tras quitar «Comandos de voz e IA» del plan) usa el
 * mensaje común de módulo no incluido; `hasPlan` false: la organización no tiene plan vigente.
 */
export function interpretErrorMessage(error: unknown, hasPlan = true): string {
  if (!(error instanceof ApiError)) return COMMAND_MESSAGES.interpretationFailed;
  if (isModuleNotInPlanError(error)) return moduleNotInPlanMessage(hasPlan);
  if (error.status === 403 || error.code === "COMMANDS_NOT_ALLOWED") return COMMAND_MESSAGES.notAllowed;
  if (error.status === 429 || error.code === "COMMAND_RATE_LIMITED") return COMMAND_MESSAGES.rateLimited;
  // HAG-158: proveedores de IA saturados (temporal) antes que «no disponible».
  if (error.code === "COMMANDS_BUSY") return COMMAND_MESSAGES.busy;
  if (error.status === 503 || error.code === "COMMANDS_UNAVAILABLE") return COMMAND_MESSAGES.unavailable;
  return COMMAND_MESSAGES.interpretationFailed;
}

/** Error de `GET /patients/resolve` → texto para el usuario. */
export function resolveErrorMessage(error: unknown): string {
  if (error instanceof ApiError && error.status === 403) return COMMAND_MESSAGES.resolveForbidden;
  if (error instanceof ApiError && error.status === 429) return COMMAND_MESSAGES.rateLimited;
  return COMMAND_MESSAGES.resolveFailed;
}

export function patientNotFoundMessage(name: string | null | undefined, documentNumber: string | null | undefined): string {
  if (name) return `No encontré a «${name}».`;
  return documentNumber ? `No encontré un paciente con CI ${documentNumber}.` : "No encontré al paciente.";
}
