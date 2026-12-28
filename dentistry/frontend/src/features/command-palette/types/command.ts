/** Contrato de `POST /commands/interpret` y `GET /patients/resolve` (HAG-147/HAG-148/HAG-152). */

export const SERVICE_INTENTS = [
  "service.find",
  "service.create",
  "service.edit",
  "quotation.prepare",
  "quotation.find",
  "quotation.pdf",
  "quotation.convert",
] as const;
export type ServiceIntent = (typeof SERVICE_INTENTS)[number];

export const TREATMENT_INTENTS = [
  "treatment.list",
  "treatment.create",
  "treatment.progress",
  "treatment.pending",
  "treatment.budget",
  "treatment.balance",
] as const;
export const ODONTOGRAM_INTENTS = [
  "odontogram.open",
  "odontogram.tooth",
  "odontogram.history",
  "odontogram.finding",
] as const;
export type TreatmentIntent = (typeof TREATMENT_INTENTS)[number];
export type OdontogramIntent = (typeof ODONTOGRAM_INTENTS)[number];

export const AGENDA_INTENTS = [
  "agenda.availability",
  "agenda.next",
  "agenda.summary",
  "appointment.cancel",
  "appointment.find",
  "appointment.reschedule",
] as const;
export type AgendaIntent = (typeof AGENDA_INTENTS)[number];

export const COMMAND_ACTION_INTENTS = [
  ...AGENDA_INTENTS,
  ...TREATMENT_INTENTS,
  ...ODONTOGRAM_INTENTS,
  ...SERVICE_INTENTS,
  "agenda.show",
  "appointment.create",
  "encounter.create",
  "patient.account",
  "patient.create",
  "patient.encounters",
  "patient.health-profile",
  "patient.open",
  "payment.register",
] as const;

export type CommandActionIntent = (typeof COMMAND_ACTION_INTENTS)[number];
export type CommandIntent = CommandActionIntent | "unknown";

export type CommandSlotName =
  | "patientName"
  | "documentNumber"
  | "date"
  | "time"
  | "targetDate"
  | "targetTime"
  | "durationMinutes"
  | "reason"
  | "practitionerName"
  | "firstName"
  | "lastName"
  | "phone"
  | "email"
  | "birthDate"
  /** payment.register: importe entero en centavos y medio de pago (CASH, TRANSFER, QR, CARD). */
  | "amountMinor"
  | "method"
  | "serviceName"
  | "priceMinor"
  | "treatmentName"
  | "toothNumber"
  | "quoteNumber";

/** El backend devuelve exactamente los slots de la acción, con null en los ausentes. */
export type CommandSlots = Partial<Record<CommandSlotName, string | number | null>> & {
  items?: { name: string; quantity: number }[] | null;
};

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
