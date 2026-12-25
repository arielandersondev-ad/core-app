import {
  Injectable,
  BadRequestException,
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
  canChoosePractitioner?: boolean;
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

    let practitionerMembershipId: string | null = null;
    if (!command.canChoosePractitioner || command.practitionerMembershipId) {
      const available = await this.practitioners.list({
        organizationId: command.organizationId,
        branchIds: [command.branchId],
      });
      const candidate = command.canChoosePractitioner
        ? command.practitionerMembershipId
        : command.createdByMembershipId;
      if (available.some((practitioner) => practitioner.membershipId === candidate)) {
        practitionerMembershipId = candidate ?? null;
      } else if (command.canChoosePractitioner) {
        throw new BadRequestException({
          statusCode: 400,
          code: 'PRACTITIONER_NOT_AVAILABLE',
          message: 'El profesional indicado no atiende en la sucursal de la cita.',
        });
      }
    }

    const appointment = new Appointment({
      organizationId: command.organizationId,
      branchId: command.branchId,
      patientId: command.patientId,
      personId: command.personId,
      practitionerMembershipId,
      treatmentId: command.treatmentId,
      scheduledStartAt: command.scheduledStartAt,
      scheduledEndAt: command.scheduledEndAt,
      reason: command.reason,
      notes: command.notes,
      createdByMembershipId: command.createdByMembershipId,
      status: 'SCHEDULED',
    });

    // El repositorio comprueba el solapamiento del profesional e inserta en la
    // misma transacción, con su agenda bloqueada (409 si ya está ocupada).
    return this.appointmentRepository.create(appointment);
  }
}
