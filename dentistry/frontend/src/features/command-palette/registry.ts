import { FDI_PATTERN } from "@/features/clinical-encounter/utils/procedures";
import {
  normalizeAmountMinor,
  normalizePaymentMethod,
  registerPaymentHref,
  type PaymentPrefill,
} from "@/features/billing/utils/payment-prefill";
import type { AgendaIntent, CommandActionIntent, CommandIntent, CommandSlots, ServiceIntent, TreatmentIntent, OdontogramIntent } from "@/features/command-palette/types/command";
import {
  planAppointment,
  slotText,
  type AppointmentDraft,
  type ResolvedPatient,
} from "@/features/command-palette/utils/command-flow";
import { splitPatientName } from "@/features/command-palette/utils/command-matching";
import { COMMAND_MESSAGES } from "@/features/command-palette/utils/command-messages";
import type { AppointmentPrefill } from "@/features/global-modals/global-modal-host";
import type { PatientPrefill } from "@/features/patient/types/patient-form";
import { agendaHref, validAgendaDate } from "@/modules/clinic/views/agenda/agenda-url";

/**
 * Registro de la paleta de comandos (HAG-150/HAG-153): intent → manejador.
 * Los manejadores navegan o preparan una vista. Las escrituras requieren
 * confirmación explícita en el formulario correspondiente.
 */

/** Tipo de documento que usa el alta de paciente para la cédula (texto libre "CI"). */
export const DEFAULT_DOCUMENT_TYPE = "CI";

/** Acciones que la paleta comprueba antes de navegar (plan y permisos de la sesión). */
export type CommandCapability = "encounter.create" | "payment.register";

export type CommandContext = {
  navigate: (href: string) => void;
  allows: (capability: CommandCapability) => boolean;
  /** Fecha civil de hoy en la zona de la organización (agenda sin fecha dictada). */
  today: () => string;
  /** Devuelven false si el plan o los permisos no lo permiten (useGlobalModals). */
  openCreatePatient: (prefill: PatientPrefill) => boolean;
  openCreateAppointment: (prefill: AppointmentPrefill) => boolean;
  /** Profesional dictado → única coincidencia en el directorio de la sucursal, o null. */
  findPractitioner: (spokenName: string | undefined) => { membershipId: string; displayName: string } | null;
};

export type CommandOutcome =
  /** La acción ya navegó o abrió un modal: la paleta se cierra. */
  | { kind: "agenda"; intent: AgendaIntent; slots: CommandSlots; patient: ResolvedPatient | null }
  | { kind: "treatment"; intent: TreatmentIntent; slots: CommandSlots; patient: ResolvedPatient }
  | { kind: "services"; intent: ServiceIntent; slots: CommandSlots; patient: ResolvedPatient | null }
  | { kind: "done" }
  | { kind: "message"; message: string }
  | { kind: "confirm"; draft: AppointmentDraft };

export type CommandHandler = {
  /**
   * required: sin nombre ni CI no se puede continuar; optional: si se nombra se
   * resuelve, si no se continúa sin paciente; none: no se resuelve.
   */
  patient: "required" | "optional" | "none";
  run: (context: CommandContext, slots: CommandSlots, patient: ResolvedPatient | null) => CommandOutcome;
};

/** Alta de paciente con nombre y documento; el CI siempre va con su tipo (el formulario lo exige). */
export function patientPrefillFromSlots(slots: CommandSlots): PatientPrefill {
  const documentNumber = slotText(slots, "documentNumber");
  const spoken = splitPatientName(slotText(slots, "patientName"));
  return {
    firstName: slotText(slots, "firstName") ?? spoken.firstName,
    lastName: slotText(slots, "lastName") ?? spoken.lastName,
    documentNumber,
    documentType: documentNumber ? DEFAULT_DOCUMENT_TYPE : undefined,
    phone: slotText(slots, "phone"),
    email: slotText(slots, "email"),
    birthDate: slotText(slots, "birthDate"),
  };
}

/** Importe (entero en centavos) y medio dictados; los valores inválidos se descartan. */
export function paymentPrefillFromSlots(slots: CommandSlots): PaymentPrefill {
  const amountMinor = normalizeAmountMinor(slots.amountMinor);
  const method = normalizePaymentMethod(slots.method);
  return { ...(amountMinor ? { amountMinor } : {}), ...(method ? { method } : {}) };
}

const patientPath = (patient: ResolvedPatient, suffix = "") => `/patients/${encodeURIComponent(patient.id)}${suffix}`;

/** Navegación a una pantalla del paciente ya resuelto. */
function patientNavigation(suffix: string, capability?: CommandCapability, forbidden?: string): CommandHandler {
  return {
    patient: "required",
    run: (context, _slots, patient) => {
      if (!patient) return { kind: "message", message: COMMAND_MESSAGES.patientRequired };
      if (capability && !context.allows(capability)) return { kind: "message", message: forbidden ?? COMMAND_MESSAGES.notAllowed };
      context.navigate(patientPath(patient, suffix));
      return { kind: "done" };
    },
  };
}

function agendaCommand(intent: AgendaIntent): CommandHandler {
  const required = intent.startsWith("appointment.");
  return {
    patient: required ? "required" : "none",
    run: (_context, slots, patient) => required && !patient
      ? { kind: "message", message: COMMAND_MESSAGES.patientRequired }
      : { kind: "agenda", intent, slots, patient: required ? patient : null },
  };
}

function treatmentCommand(intent: TreatmentIntent): CommandHandler {
  return {
    patient: "required",
    run: (_context, slots, patient) => patient
      ? { kind: "treatment", intent, slots, patient }
      : { kind: "message", message: COMMAND_MESSAGES.patientRequired },
  };
}

function odontogramCommand(intent: OdontogramIntent): CommandHandler {
  return {
    patient: "required",
    run: (context, slots, patient) => {
      if (!patient) return { kind: "message", message: COMMAND_MESSAGES.patientRequired };
      const tooth = slotText(slots, "toothNumber");
      if ((tooth && !FDI_PATTERN.test(tooth)) || (!tooth && (intent === "odontogram.tooth" || intent === "odontogram.finding"))) {
        return { kind: "message", message: "Indica una pieza válida de dos dígitos en nomenclatura FDI." };
      }
      const params = new URLSearchParams();
      if (tooth) params.set("tooth", tooth);
      if (intent === "odontogram.finding") params.set("mode", "finding");
      if (intent === "odontogram.history") params.set("mode", "history");
      context.navigate(patientPath(patient, "/odontogram") + (params.size ? "?" + params : ""));
      return { kind: "done" };
    },
  };
}

function serviceCommand(intent: ServiceIntent): CommandHandler {
  return {
    patient: intent === "quotation.prepare" ? "optional" : "none",
    run: (_context, slots, patient) => ({ kind: "services", intent, slots, patient }),
  };
}

export const COMMAND_REGISTRY: Readonly<Record<CommandActionIntent, CommandHandler>> = {
  "agenda.availability": agendaCommand("agenda.availability"),
  "agenda.next": agendaCommand("agenda.next"),
  "agenda.summary": agendaCommand("agenda.summary"),
  "appointment.cancel": agendaCommand("appointment.cancel"),
  "appointment.find": agendaCommand("appointment.find"),
  "appointment.reschedule": agendaCommand("appointment.reschedule"),
  "treatment.list": treatmentCommand("treatment.list"),
  "treatment.create": treatmentCommand("treatment.create"),
  "treatment.progress": treatmentCommand("treatment.progress"),
  "treatment.pending": treatmentCommand("treatment.pending"),
  "treatment.budget": treatmentCommand("treatment.budget"),
  "treatment.balance": treatmentCommand("treatment.balance"),
  "odontogram.open": odontogramCommand("odontogram.open"),
  "odontogram.tooth": odontogramCommand("odontogram.tooth"),
  "odontogram.history": odontogramCommand("odontogram.history"),
  "odontogram.finding": odontogramCommand("odontogram.finding"),
  "service.find": serviceCommand("service.find"),
  "service.create": serviceCommand("service.create"),
  "service.edit": serviceCommand("service.edit"),
  "quotation.prepare": serviceCommand("quotation.prepare"),
  "quotation.find": serviceCommand("quotation.find"),
  "quotation.pdf": serviceCommand("quotation.pdf"),
  "quotation.convert": serviceCommand("quotation.convert"),
  "patient.account": patientNavigation("/account"),
  "patient.open": patientNavigation(""),
  "patient.encounters": patientNavigation("/clinical-encounters"),
  "patient.health-profile": patientNavigation("/health-profile"),
  "encounter.create": patientNavigation(
    "/clinical-encounters/new",
    "encounter.create",
    COMMAND_MESSAGES.createEncounterForbidden,
  ),
  "payment.register": {
    patient: "required",
    run: (context, slots, patient) => {
      if (!patient) return { kind: "message", message: COMMAND_MESSAGES.patientRequired };
      if (!context.allows("payment.register")) return { kind: "message", message: COMMAND_MESSAGES.registerPaymentForbidden };
      context.navigate(registerPaymentHref(patient.id, paymentPrefillFromSlots(slots)));
      return { kind: "done" };
    },
  },
  "agenda.show": {
    patient: "none",
    run: (context, slots) => {
      const practitioner = context.findPractitioner(slotText(slots, "practitionerName"));
      context.navigate(
        agendaHref({
          date: validAgendaDate(slotText(slots, "date")) ?? context.today(),
          practitionerMembershipId: practitioner?.membershipId,
        }),
      );
      return { kind: "done" };
    },
  },
  "patient.create": {
    patient: "none",
    run: (context, slots) =>
      context.openCreatePatient(patientPrefillFromSlots(slots))
        ? { kind: "done" }
        : { kind: "message", message: COMMAND_MESSAGES.createPatientForbidden },
  },
  "appointment.create": {
    patient: "optional",
    run: (context, slots, patient) => {
      const plan = planAppointment(slots, patient, context.findPractitioner(slotText(slots, "practitionerName")));
      if (plan.kind === "confirm") return plan;
      return context.openCreateAppointment(plan.prefill)
        ? { kind: "done" }
        : { kind: "message", message: COMMAND_MESSAGES.createAppointmentForbidden };
    },
  },
};

/** Manejador del intent, o null para `unknown` o un intent que este cliente no conoce. */
export function handlerFor(intent: CommandIntent): CommandHandler | null {
  return Object.hasOwn(COMMAND_REGISTRY, intent) ? COMMAND_REGISTRY[intent as CommandActionIntent] : null;
}
