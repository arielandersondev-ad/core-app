/** Estado de una cita tal como lo muestra la agenda (traducido del estado de la API). */
export type AppointmentStatus =
  | "programada"
  | "confirmada"
  | "en_sala"
  | "en_curso"
  | "completada"
  | "no_asistio"
  | "cancelada";

/** Cita de la agenda: modelo de vista construido a partir de `AppointmentDto`. */
export interface Appointment {
  id: string;
  patientId: string;
  patientName?: string;
  personName?: string;
  patientPhone?: string;
  personPhone?: string;
  /** Motivo de la cita, ya recortado; es la etiqueta que se muestra. */
  reasonLabel?: string;
  /** Membresía del profesional asignado; vacío si la cita no tiene profesional. */
  professionalId: string;
  date: string;
  startTime: string;
  endTime: string;
  status: AppointmentStatus;
  notes: string;
  reason?: string;
  patientType?: "patient" | "person";
  /** Sucursal real de la cita (API); la necesita la atención rápida. */
  branchId?: string;
  /** Zona IANA de la sucursal: `date`, `startTime` y `endTime` están en esta zona. */
  timeZone?: string;
}

export const statusLabels: Record<AppointmentStatus, string> = {
  programada: "Programada",
  confirmada: "Confirmada",
  en_sala: "En sala de espera",
  en_curso: "En sillón",
  completada: "Completada",
  no_asistio: "No asistió",
  cancelada: "Cancelada",
};

/** Texto de la cita en tarjetas, grilla y mensajes cuando no hay motivo. */
export const DEFAULT_APPOINTMENT_LABEL = "Consulta odontológica";
