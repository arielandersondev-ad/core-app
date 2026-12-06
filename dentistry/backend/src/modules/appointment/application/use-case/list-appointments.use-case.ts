import { Injectable } from '@nestjs/common';
import { Appointment } from '../../domain/entities/appointment.entity.js';
import {
  AppointmentErrors,
  MAX_APPOINTMENT_RANGE_DAYS,
} from '../appointment.errors.js';
import {
  AppointmentRepository,
  FindAppointmentsFilters,
} from '../../domain/repositories/appointment.repository.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Agenda filtrada. Un rango explícito no puede superar
 * `MAX_APPOINTMENT_RANGE_DAYS`; sin rango (p. ej. las citas de un paciente) la
 * respuesta se limita a `MAX_APPOINTMENT_ROWS` citas por orden de inicio.
 */
@Injectable()
export class ListAppointmentsUseCase {
  constructor(private readonly appointmentRepository: AppointmentRepository) {}

  async execute(filters: FindAppointmentsFilters): Promise<Appointment[]> {
    const { startDate, endDate } = filters;
    if (
      startDate &&
      endDate &&
      endDate.getTime() - startDate.getTime() > MAX_APPOINTMENT_RANGE_DAYS * DAY_MS
    ) {
      throw AppointmentErrors.rangeTooLarge();
    }
    return this.appointmentRepository.findByFilters(filters);
  }
}
