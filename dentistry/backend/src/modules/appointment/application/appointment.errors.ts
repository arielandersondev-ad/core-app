import { HttpStatus } from '@nestjs/common';
import { CodedHttpException } from '../../../common/presentation/http/coded-http-exception.js';

/** Rango máximo de la agenda en una consulta (`startDate`..`endDate`). */
export const MAX_APPOINTMENT_RANGE_DAYS = 92;
/** Tope de citas por respuesta; la agenda de día/semana queda muy por debajo. */
export const MAX_APPOINTMENT_ROWS = 500;

/** Catálogo de errores estables de citas. */
export const AppointmentErrors = {
  concurrentChange: () =>
    new CodedHttpException(HttpStatus.CONFLICT, 'APPOINTMENT_CHANGED', 'La cita cambió; vuelve a cargarla antes de editarla.'),
  editingClosed: () =>
    new CodedHttpException(HttpStatus.CONFLICT, 'APPOINTMENT_NOT_EDITABLE', 'Solo se pueden editar citas programadas, confirmadas o en sala de espera.'),
  practitionerOverlap: () =>
    new CodedHttpException(
      HttpStatus.CONFLICT,
      'APPOINTMENT_PRACTITIONER_OVERLAP',
      'El profesional ya cuenta con una cita programada en ese rango de horario.',
    ),
  rangeTooLarge: () =>
    new CodedHttpException(
      HttpStatus.BAD_REQUEST,
      'APPOINTMENT_RANGE_TOO_LARGE',
      `El rango de fechas no puede superar ${MAX_APPOINTMENT_RANGE_DAYS} días.`,
    ),
} as const;
