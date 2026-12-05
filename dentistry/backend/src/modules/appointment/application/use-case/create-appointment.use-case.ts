import {
  Injectable,
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { Appointment } from '../../domain/entities/appointment.entity.js';
import { AppointmentRepository } from '../../domain/repositories/appointment.repository.js';
import { PractitionerDirectory } from '../../../practitioner/domain/repositories/practitioner.directory.js';

export interface CreateAppointmentCommand {
  organizationId: string;
  branchId: string;
  authorizedBranchIds: string[];
  patientId?: string;
  personId?: string;
  practitionerMembershipId?: string | null;
  treatmentId?: string | null;
  scheduledStartAt: Date;
  scheduledEndAt: Date;
  reason?: string | null;
  notes?: string | null;
  createdByMembershipId: string;
}

@Injectable()
export class CreateAppointmentUseCase {
  constructor(
    private readonly appointmentRepository: AppointmentRepository,
    private readonly practitioners: PractitionerDirectory,
  ) {}

  async execute(command: CreateAppointmentCommand): Promise<Appointment> {
    if (!command.authorizedBranchIds.includes(command.branchId)) {
      throw new ForbiddenException('No tiene acceso a la sucursal indicada.');
    }
    if (
      Number.isNaN(command.scheduledStartAt?.getTime()) ||
      Number.isNaN(command.scheduledEndAt?.getTime()) ||
      command.scheduledStartAt >= command.scheduledEndAt
    ) {
      throw new BadRequestException(
        'La hora de inicio debe ser anterior a la hora de fin.',
      );
    }
    // Must have either patientId or personId
    if (!command.patientId && !command.personId) {
      throw new BadRequestException(
        'Debe especificar un paciente o una persona de contacto para la cita.',
      );
    }

    if (
      !(await this.appointmentRepository.referencesBelongToOrganization({
        organizationId: command.organizationId,
        patientId: command.patientId,
        personId: command.personId,
        treatmentId: command.treatmentId,
      }))
    ) {
      throw new BadRequestException(
        'Paciente, persona o tratamiento inválido para la organización.',
      );
    }

    // El profesional debe estar en el directorio de la sucursal de la cita.
    if (command.practitionerMembershipId) {
      const available = await this.practitioners.list({
        organizationId: command.organizationId,
        branchIds: [command.branchId],
      });
      if (
        !available.some(
          (practitioner) =>
            practitioner.membershipId === command.practitionerMembershipId,
        )
      ) {
        throw new BadRequestException({
          statusCode: 400,
          code: 'PRACTITIONER_NOT_AVAILABLE',
          message: 'El profesional indicado no atiende en la sucursal de la cita.',
        });
      }
    }

    // Comprobar que no exista solapamiento de horario para el profesional si se especificó uno
    if (command.practitionerMembershipId) {
      const hasOverlap = await this.appointmentRepository.hasOverlap({
        organizationId: command.organizationId,
        branchId: command.branchId,
        practitionerMembershipId: command.practitionerMembershipId,
        scheduledStartAt: command.scheduledStartAt,
        scheduledEndAt: command.scheduledEndAt,
      });

      if (hasOverlap) {
        throw new ConflictException(
          'El profesional ya cuenta con una cita programada en ese rango de horario.',
        );
      }
    }

    const appointment = new Appointment({
      organizationId: command.organizationId,
      branchId: command.branchId,
      patientId: command.patientId,
      personId: command.personId,
      practitionerMembershipId: command.practitionerMembershipId ?? null,
      treatmentId: command.treatmentId,
      scheduledStartAt: command.scheduledStartAt,
      scheduledEndAt: command.scheduledEndAt,
      reason: command.reason,
      notes: command.notes,
      createdByMembershipId: command.createdByMembershipId,
      status: 'SCHEDULED',
    });

    return this.appointmentRepository.create(appointment);
  }
}
