import type { DentalWhatsAppContext, WhatsAppTemplateKey } from "@/shared/utils/whatsapp-generator";
import { type Appointment, DEFAULT_APPOINTMENT_LABEL } from "./model";

/** Plantilla inicial según el estado de la cita. */
export function defaultWhatsAppTemplate(status: Appointment["status"]): WhatsAppTemplateKey {
  if (status === "en_sala") return "turno_listo";
  if (status === "no_asistio") return "no_show";
  if (status === "completada") return "post_tratamiento";
  return "confirmacion";
}

/** Contexto del mensaje; `clinicName` es el de la organización de la sesión (undefined da un texto neutro). */
export function buildAppointmentWhatsAppContext(apt: Appointment, professionalName: string | undefined, clinicName: string | undefined): DentalWhatsAppContext {
  return {
    patientName: apt.patientName || apt.personName || "Paciente sin nombre",
    patientPhone: apt.patientPhone || apt.personPhone || "",
    serviceName: apt.reasonLabel || DEFAULT_APPOINTMENT_LABEL,
    dateStr: new Date(apt.date + "T12:00:00").toLocaleDateString("es-BO", { weekday: "long", day: "numeric", month: "long" }),
    timeStr: apt.startTime,
    clinicName,
    professionalName,
  };
}
