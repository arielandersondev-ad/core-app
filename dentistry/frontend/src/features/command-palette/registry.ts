import type { CommandActionIntent, CommandIntent, CommandSlots } from "@/features/command-palette/types/command";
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

/**
 * Registro de la paleta de comandos (HAG-150): intent → manejador. Cada
 * manejador solo navega o abre un alta con datos; ninguno guarda nada. La
 * única escritura posible (crear la cita) ocurre tras pulsar «Confirmar» en la
 * tarjeta que devuelve `appointment.create`.
 */

/** Tipo de documento que usa el alta de paciente para la cédula (texto libre "CI"). */
export const DEFAULT_DOCUMENT_TYPE = "CI";

export type CommandContext = {
  navigate: (href: string) => void;
  /** Devuelven false si el plan o los permisos no lo permiten (useGlobalModals). */
  openCreatePatient: (prefill: PatientPrefill) => boolean;
  openCreateAppointment: (prefill: AppointmentPrefill) => boolean;
  /** Profesional dictado → única coincidencia en el directorio de la sucursal, o null. */
  findPractitioner: (spokenName: string | undefined) => { membershipId: string; displayName: string } | null;
};

export type CommandOutcome =
  /** La acción ya navegó o abrió un modal: la paleta se cierra. */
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

export const COMMAND_REGISTRY: Readonly<Record<CommandActionIntent, CommandHandler>> = {
  "patient.account": {
    patient: "required",
    run: (context, _slots, patient) => {
      if (!patient) return { kind: "message", message: COMMAND_MESSAGES.patientRequired };
      context.navigate(`/patients/${encodeURIComponent(patient.id)}/account`);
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
