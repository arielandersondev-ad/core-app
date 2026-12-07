/** Contrato de `POST /commands/interpret` y `GET /patients/resolve` (HAG-147/HAG-148). */

export const COMMAND_ACTION_INTENTS = ["appointment.create", "patient.account", "patient.create"] as const;

export type CommandActionIntent = (typeof COMMAND_ACTION_INTENTS)[number];
export type CommandIntent = CommandActionIntent | "unknown";

export type CommandSlotName =
  | "patientName"
  | "documentNumber"
  | "date"
  | "time"
  | "durationMinutes"
  | "reason"
  | "practitionerName"
  | "firstName"
  | "lastName"
  | "phone"
  | "email"
  | "birthDate";

/** El backend devuelve exactamente los slots de la acción, con null en los ausentes. */
export type CommandSlots = Partial<Record<CommandSlotName, string | number | null>>;

export type InterpretedCommand = {
  intent: CommandIntent;
  slots: CommandSlots;
  /** Resumen en español construido por el backend ("Entendí: …"). */
  summary: string;
};

export type PatientCandidate = {
  id: string;
  firstName: string;
  lastName: string;
  /** Solo los 3 últimos caracteres visibles ("****738"). */
  documentNumberMasked: string | null;
  /** Fecha civil "YYYY-MM-DD". */
  birthDate: string | null;
  phoneMasked: string | null;
};

export type ResolvePatientsResult = {
  candidates: PatientCandidate[];
  hasMore: boolean;
};

export type ResolvePatientsCriteria = {
  name?: string;
  documentNumber?: string;
};
