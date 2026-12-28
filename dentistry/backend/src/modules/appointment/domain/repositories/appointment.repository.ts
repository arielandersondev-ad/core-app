import { Appointment } from '../entities/appointment.entity.js';

export interface FindAppointmentsFilters {
  organizationId: string;
  authorizedBranchIds: string[];
  branchId?: string;
  patientId?: string;
  practitionerMembershipId?: string;
  overlaps?: boolean;
  startDate?: Date;
  endDate?: Date;
  /**
   * Día de calendario `YYYY-MM-DD`: incluye las citas que empiezan ese día en
   * la zona horaria de su sucursal.
   */
  civilDate?: string;
  status?: string;
}

export interface CheckOverlapParams {
  organizationId: string;
  branchId?: string;
  practitionerMembershipId?: string | null;
  scheduledStartAt: Date;
  scheduledEndAt: Date;
  excludeAppointmentId?: string;
}

export interface AppointmentReferences {
  organizationId: string;
  patientId?: string;
  personId?: string;
  treatmentId?: string | null;
}

export type AppointmentModification = {
  practitionerMembershipId: string | null;
  scheduledStartAt: Date;
  scheduledEndAt: Date;
  reason: string | null;
};

export abstract class AppointmentRepository {
  /**
   * Inserta la cita. Si tiene profesional, comprueba en la misma transacción
   * y con su agenda bloqueada que no se solape con otra cita no cancelada;
   * si se solapa lanza el 409 `APPOINTMENT_PRACTITIONER_OVERLAP`.
   */
  abstract create(appointment: Appointment): Promise<Appointment>;
  abstract findById(
    id: string,
    organizationId: string,
  ): Promise<Appointment | null>;
  abstract findByFilters(
    filters: FindAppointmentsFilters,
  ): Promise<Appointment[]>;
  /** Consulta de solapamiento sin bloqueo (informativa). */
  abstract hasOverlap(params: CheckOverlapParams): Promise<boolean>;
  abstract referencesBelongToOrganization(
    params: AppointmentReferences,
  ): Promise<boolean>;
  abstract update(
    appointment: Appointment,
    organizationId: string,
  ): Promise<Appointment | null>;
  abstract updateDetails(
    appointment: Appointment,
    details: AppointmentModification,
    actor: { userId: string; membershipId: string },
  ): Promise<Appointment>;
}
