import {
  Appointment,
  type AppointmentStatus,
} from '../domain/entities/appointment.entity.js';

export interface AppointmentRow {
  id: string;
  organizationId: string;
  branchId: string;
  patientId: string;
  personId?: string | null;
  practitionerMembershipId?: string | null;
  treatmentId: string | null;
  scheduledStartAt: Date;
  scheduledEndAt: Date;
  status: string;
  reason: string | null;
  notes: string | null;
  createdByMembershipId: string;
  updatedByMembershipId: string | null;
  rowVersion: number;
  canceledAt: Date | null;
  canceledByMembershipId: string | null;
  cancellationReason: string | null;
  createdAt: Date;
  updatedAt: Date;
  patientName?: string | null;
  patientPhone?: string | null;
  personName?: string | null;
  personPhone?: string | null;
}

export function toAppointmentEntity(row: AppointmentRow): Appointment {
  return new Appointment({
    id: row.id,
    organizationId: row.organizationId,
    branchId: row.branchId,
    patientId: row.patientId || undefined,
    personId: (row as any).personId || undefined,
    practitionerMembershipId: row.practitionerMembershipId ?? null,
    treatmentId: row.treatmentId,
    scheduledStartAt: row.scheduledStartAt,
    scheduledEndAt: row.scheduledEndAt,
    status: row.status as AppointmentStatus,
    reason: row.reason,
    notes: row.notes,
    createdByMembershipId: row.createdByMembershipId,
    updatedByMembershipId: row.updatedByMembershipId,
    rowVersion: row.rowVersion,
    canceledAt: row.canceledAt,
    canceledByMembershipId: row.canceledByMembershipId,
    cancellationReason: row.cancellationReason,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    patientName: row.patientName ?? null,
    patientPhone: row.patientPhone ?? null,
    personName: row.personName ?? null,
    personPhone: row.personPhone ?? null,
  });
}
