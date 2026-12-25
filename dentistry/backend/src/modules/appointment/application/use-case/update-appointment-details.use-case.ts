import { BadRequestException, Injectable } from '@nestjs/common';
import { GetAppointmentByIdUseCase } from './get-appointment-by-id.use-case.js';
import { AppointmentRepository, type AppointmentModification } from '../../domain/repositories/appointment.repository.js';
import { PractitionerDirectory } from '../../../practitioner/domain/repositories/practitioner.directory.js';
import { AppointmentErrors } from '../appointment.errors.js';

@Injectable()
export class UpdateAppointmentDetailsUseCase {
  constructor(
    private readonly getAppointment: GetAppointmentByIdUseCase,
    private readonly appointments: AppointmentRepository,
    private readonly practitioners: PractitionerDirectory,
  ) {}

  async execute(input: {
    id: string;
    organizationId: string;
    branchIds: string[];
    rowVersion: number;
    details: AppointmentModification;
    actor: { userId: string; membershipId: string };
  }) {
    const current = await this.getAppointment.execute(input.id, input.organizationId, input.branchIds);
    if (current.rowVersion !== input.rowVersion) throw AppointmentErrors.concurrentChange();
    if (!['SCHEDULED', 'CONFIRMED', 'WAITING_ROOM'].includes(current.status)) throw AppointmentErrors.editingClosed();
    const { scheduledStartAt, scheduledEndAt, practitionerMembershipId } = input.details;
    if (!Number.isFinite(scheduledStartAt.getTime()) || !Number.isFinite(scheduledEndAt.getTime()) ||
        scheduledStartAt >= scheduledEndAt) {
      throw new BadRequestException('La hora de inicio debe ser anterior a la hora de fin.');
    }
    const scheduleChanged = current.scheduledStartAt.getTime() !== scheduledStartAt.getTime() ||
      current.scheduledEndAt.getTime() !== scheduledEndAt.getTime();
    const practitionerChanged = practitionerMembershipId !== current.practitionerMembershipId;
    if (practitionerMembershipId && (practitionerChanged || scheduleChanged)) {
      const available = await this.practitioners.list({ organizationId: current.organizationId, branchIds: [current.branchId] });
      if (!available.some((member) => member.membershipId === practitionerMembershipId)) {
        throw new BadRequestException({
          statusCode: 400,
          code: 'PRACTITIONER_NOT_AVAILABLE',
          message: 'El profesional indicado no atiende en la sucursal de la cita.',
        });
      }
    }
    const reason = input.details.reason?.trim() || null;
    if (!scheduleChanged && !practitionerChanged && reason === current.reason) return current;
    return this.appointments.updateDetails(current, { ...input.details, reason }, input.actor);
  }
}
