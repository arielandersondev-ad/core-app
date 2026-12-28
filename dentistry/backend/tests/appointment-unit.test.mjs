import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Appointment } from '../dist/modules/appointment/domain/entities/appointment.entity.js';
import { CreateAppointmentUseCase } from '../dist/modules/appointment/application/use-case/create-appointment.use-case.js';
import { CreateAppointmentDto } from '../dist/modules/appointment/presentation/dto/create-appointment.dto.js';
import { PrismaAppointmentRepository } from '../dist/modules/appointment/infrastructure/prisma-appointment.repository.js';
import { AppointmentErrors } from '../dist/modules/appointment/application/appointment.errors.js';
import { collection } from './support/in-memory-orm.mjs';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

// HAG-93: directorio de profesionales en memoria (membershipId -> sucursales).
function practitionerDirectory(entries) {
  return {
    list: async ({ branchIds }) =>
      Object.entries(entries)
        .filter(([, branches]) => branches.some((id) => branchIds.includes(id)))
        .map(([membershipId, branches]) => ({
          membershipId,
          displayName: 'Profesional',
          roleName: null,
          branchIds: branches.filter((id) => branchIds.includes(id)),
        })),
  };
}


const actor = randomUUID();
const organizationId = randomUUID();
const branchId = randomUUID();

// ============================================================================
// 1. DOMAIN ENTITY TESTS: Appointment
// ============================================================================

test('Appointment Entity: rechaza rango temporal inválido (start >= end o fechas no válidas)', () => {
  const personId = randomUUID();

  // Caso 1: start > end
  assert.throws(
    () =>
      new Appointment({
        organizationId,
        branchId,
        personId,
        practitionerMembershipId: actor,
        createdByMembershipId: actor,
        scheduledStartAt: new Date('2026-11-01T11:00:00Z'),
        scheduledEndAt: new Date('2026-11-01T10:00:00Z'),
      }),
    /La hora de inicio debe ser anterior a la hora de fin/,
  );

  // Caso 2: start === end (duración 0)
  assert.throws(
    () =>
      new Appointment({
        organizationId,
        branchId,
        personId,
        practitionerMembershipId: actor,
        createdByMembershipId: actor,
        scheduledStartAt: new Date('2026-11-01T10:00:00Z'),
        scheduledEndAt: new Date('2026-11-01T10:00:00Z'),
      }),
    /La hora de inicio debe ser anterior a la hora de fin/,
  );

  // Caso 3: fechas inválidas (NaN)
  assert.throws(
    () =>
      new Appointment({
        organizationId,
        branchId,
        personId,
        practitionerMembershipId: actor,
        createdByMembershipId: actor,
        scheduledStartAt: new Date('invalid-date'),
        scheduledEndAt: new Date('2026-11-01T10:00:00Z'),
      }),
    /La hora de inicio debe ser anterior a la hora de fin/,
  );
});

test('Appointment Entity: exige al menos patientId o personId', () => {
  assert.throws(
    () =>
      new Appointment({
        organizationId,
        branchId,
        practitionerMembershipId: actor,
        createdByMembershipId: actor,
        scheduledStartAt: new Date('2026-11-01T10:00:00Z'),
        scheduledEndAt: new Date('2026-11-01T10:30:00Z'),
      }),
    /asociado un paciente o una persona de contacto/,
  );
});

test('Appointment Entity: inicializa correctamente con paciente o persona, sin servicios (HAG-95)', () => {
  const patientId = randomUUID();

  const apptWithPatient = new Appointment({
    organizationId,
    branchId,
    patientId,
    practitionerMembershipId: actor,
    createdByMembershipId: actor,
    scheduledStartAt: new Date('2026-11-01T10:00:00Z'),
    scheduledEndAt: new Date('2026-11-01T10:30:00Z'),
    reason: 'Control semestral',
    notes: 'Paciente puntual',
  });

  assert.equal(apptWithPatient.patientId, patientId);
  assert.equal(apptWithPatient.personId, null);
  assert.equal(apptWithPatient.status, 'SCHEDULED');
  assert.equal(apptWithPatient.rowVersion, 1);
  assert.equal('serviceIds' in apptWithPatient.toJSON(), false);
  assert.equal(apptWithPatient.reason, 'Control semestral');
  assert.equal(apptWithPatient.notes, 'Paciente puntual');

  // Caso con solo personId (prospecto sin paciente)
  const personId = randomUUID();
  const apptWithPerson = new Appointment({
    organizationId,
    branchId,
    personId,
    practitionerMembershipId: actor,
    createdByMembershipId: actor,
    scheduledStartAt: new Date('2026-11-01T11:00:00Z'),
    scheduledEndAt: new Date('2026-11-01T11:45:00Z'),
  });

  assert.equal(apptWithPerson.patientId, null);
  assert.equal(apptWithPerson.personId, personId);
  assert.equal('serviceId' in apptWithPerson.toJSON(), false);
});

test('Appointment Entity: ciclo de vida de transiciones de estado y restricciones de negocio', () => {
  const appt = new Appointment({
    organizationId,
    branchId,
    personId: randomUUID(),
    practitionerMembershipId: actor,
    createdByMembershipId: actor,
    scheduledStartAt: new Date('2026-11-01T10:00:00Z'),
    scheduledEndAt: new Date('2026-11-01T10:30:00Z'),
  });

  assert.equal(appt.status, 'SCHEDULED');

  appt.confirm();
  assert.equal(appt.status, 'CONFIRMED');

  appt.markInWaitingRoom();
  assert.equal(appt.status, 'WAITING_ROOM');

  appt.start();
  assert.equal(appt.status, 'IN_PROGRESS');

  appt.complete();
  assert.equal(appt.status, 'COMPLETED');

  // No se puede confirmar ni cancelar una cita ya completada
  assert.throws(() => appt.confirm(), /ya completada/);
  assert.throws(() => appt.markInWaitingRoom(), /ya completada/);
  assert.throws(() => appt.start(), /ya completada/);
  assert.throws(() => appt.cancel(actor, 'Cancelación tardía'), /completada/);

  // Nueva cita para probar cancelación
  const apptToCancel = new Appointment({
    organizationId,
    branchId,
    personId: randomUUID(),
    practitionerMembershipId: actor,
    createdByMembershipId: actor,
    scheduledStartAt: new Date('2026-11-01T12:00:00Z'),
    scheduledEndAt: new Date('2026-11-01T12:30:00Z'),
  });

  assert.throws(() => apptToCancel.cancel(actor, '   '), /El motivo de cancelación es obligatorio/);

  apptToCancel.cancel(actor, 'Paciente solicitó reprogramar');
  assert.equal(apptToCancel.status, 'CANCELED');
  assert.equal(apptToCancel.canceledByMembershipId, actor);
  assert.equal(apptToCancel.cancellationReason, 'Paciente solicitó reprogramar');
  assert.ok(apptToCancel.canceledAt instanceof Date);

  // No se puede confirmar ni reactivar una cita cancelada directamente
  assert.throws(() => apptToCancel.confirm(), /cancelada/);
  assert.throws(() => apptToCancel.markInWaitingRoom(), /cancelada/);
  assert.throws(() => apptToCancel.start(), /cancelada/);
  assert.throws(() => apptToCancel.complete(), /cancelada/);
});

// ============================================================================
// 2. USE CASE TESTS: CreateAppointmentUseCase
// ============================================================================

test('CreateAppointmentUseCase: rechaza acceso si la sucursal no está autorizada para el actor', async () => {
  const useCase = new CreateAppointmentUseCase({
    referencesBelongToOrganization: async () => true,
    hasOverlap: async () => false,
    create: async (a) => a,
  }, practitionerDirectory({ [actor]: [branchId] }));

  await assert.rejects(
    useCase.execute({
      organizationId,
      branchId,
      authorizedBranchIds: [randomUUID()], // sucursal distinta
      patientId: randomUUID(),
      practitionerMembershipId: actor,
      scheduledStartAt: new Date('2026-11-01T09:00:00Z'),
      scheduledEndAt: new Date('2026-11-01T09:30:00Z'),
      createdByMembershipId: actor,
    }),
    { status: 403, message: 'No tiene acceso a la sucursal indicada.' },
  );
});

test('CreateAppointmentUseCase: el propietario autorizado puede elegir otro profesional de la sucursal', async () => {
  const dentist = randomUUID();
  let directoryScope = null;
  let saved = null;
  const directory = practitionerDirectory({ [dentist]: [branchId] });
  const useCase = new CreateAppointmentUseCase(
    {
      referencesBelongToOrganization: async () => true,
      hasOverlap: async () => false,
      create: async (a) => (saved = a),
    },
    {
      list: async (scope) => {
        directoryScope = scope;
        return directory.list(scope);
      },
    },
  );

  await useCase.execute({
    organizationId,
    branchId,
    authorizedBranchIds: [branchId],
    patientId: randomUUID(),
    canChoosePractitioner: true,
    practitionerMembershipId: dentist,
    scheduledStartAt: new Date('2026-11-01T09:00:00Z'),
    scheduledEndAt: new Date('2026-11-01T09:30:00Z'),
    createdByMembershipId: actor,
  });
  assert.deepEqual(directoryScope, { organizationId, branchIds: [branchId] });
  assert.equal(saved.practitionerMembershipId, dentist);
  assert.equal(saved.createdByMembershipId, actor);
});

test('CreateAppointmentUseCase: ignora el profesional solicitado para un odontólogo o recepción', async () => {
  const dentist = randomUUID();
  const useCase = new CreateAppointmentUseCase({
    referencesBelongToOrganization: async () => true,
    create: async (appointment) => appointment,
  }, practitionerDirectory({ [actor]: [branchId], [dentist]: [branchId] }));
  const command = {
    organizationId,
    branchId,
    authorizedBranchIds: [branchId],
    patientId: randomUUID(),
    scheduledStartAt: new Date('2026-11-01T09:00:00Z'),
    scheduledEndAt: new Date('2026-11-01T09:30:00Z'),
    practitionerMembershipId: dentist,
  };
  const ownAppointment = await useCase.execute({ ...command, createdByMembershipId: actor });
  const receptionAppointment = await useCase.execute({ ...command, createdByMembershipId: randomUUID() });
  assert.equal(ownAppointment.practitionerMembershipId, actor);
  assert.equal(receptionAppointment.practitionerMembershipId, null);
});

test('CreateAppointmentUseCase: rechaza profesionales fuera del directorio o de otra sucursal (PRACTITIONER_NOT_AVAILABLE)', async () => {
  const otherBranchDentist = randomUUID();
  let writes = 0;
  const useCase = new CreateAppointmentUseCase(
    {
      referencesBelongToOrganization: async () => true,
      hasOverlap: async () => false,
      create: async (a) => {
        writes++;
        return a;
      },
    },
    practitionerDirectory({ [actor]: [branchId], [otherBranchDentist]: [randomUUID()] }),
  );
  const command = {
    canChoosePractitioner: true,
    organizationId,
    branchId,
    authorizedBranchIds: [branchId],
    patientId: randomUUID(),
    scheduledStartAt: new Date('2026-11-01T09:00:00Z'),
    scheduledEndAt: new Date('2026-11-01T09:30:00Z'),
    createdByMembershipId: actor,
  };

  for (const practitionerMembershipId of [randomUUID(), otherBranchDentist]) {
    await assert.rejects(useCase.execute({ ...command, practitionerMembershipId }), (error) => {
      assert.equal(error.status, 400);
      assert.equal(error.getResponse().code, 'PRACTITIONER_NOT_AVAILABLE');
      return true;
    });
  }
  assert.equal(writes, 0);
  // Sin profesional la cita sigue siendo válida (queda sin asignar).
  await useCase.execute(command);
  assert.equal(writes, 1);
});

test('CreateAppointmentUseCase: rechaza si faltan tanto patientId como personId', async () => {
  const useCase = new CreateAppointmentUseCase({
    referencesBelongToOrganization: async () => true,
    hasOverlap: async () => false,
    create: async (a) => a,
  }, practitionerDirectory({ [actor]: [branchId] }));

  await assert.rejects(
    useCase.execute({
      organizationId,
      branchId,
      authorizedBranchIds: [branchId],
      practitionerMembershipId: actor,
      scheduledStartAt: new Date('2026-11-01T09:00:00Z'),
      scheduledEndAt: new Date('2026-11-01T09:30:00Z'),
      createdByMembershipId: actor,
    }),
    { status: 400, message: 'Debe especificar un paciente o una persona de contacto para la cita.' },
  );
});

test('CreateAppointmentUseCase: rechaza fechas invertidas o fecha fin igual/menor a inicio', async () => {
  const useCase = new CreateAppointmentUseCase({
    referencesBelongToOrganization: async () => true,
    hasOverlap: async () => false,
    create: async (a) => a,
  }, practitionerDirectory({ [actor]: [branchId] }));

  await assert.rejects(
    useCase.execute({
      organizationId,
      branchId,
      authorizedBranchIds: [branchId],
      patientId: randomUUID(),
      practitionerMembershipId: actor,
      scheduledStartAt: new Date('2026-11-01T10:00:00Z'),
      scheduledEndAt: new Date('2026-11-01T09:30:00Z'), // Fin antes que inicio
      createdByMembershipId: actor,
    }),
    { status: 400, message: 'La hora de inicio debe ser anterior a la hora de fin.' },
  );
});

test('CreateAppointmentUseCase: rechaza referencias ajenas o inactivas (paciente, persona, servicio o tratamiento)', async () => {
  const mockRepo = {
    referencesBelongToOrganization: async () => false,
    hasOverlap: async () => false,
    create: async (a) => a,
  };
  const useCase = new CreateAppointmentUseCase(mockRepo, practitionerDirectory({ [actor]: [branchId] }));

  await assert.rejects(
    useCase.execute({
      organizationId,
      branchId,
      authorizedBranchIds: [branchId],
      patientId: randomUUID(),
      practitionerMembershipId: actor,
      scheduledStartAt: new Date('2026-11-01T09:00:00Z'),
      scheduledEndAt: new Date('2026-11-01T09:30:00Z'),
      createdByMembershipId: actor,
    }),
    {
      status: 400,
      message: 'Paciente, persona o tratamiento inválido para la organización.',
    },
  );
});

test('CreateAppointmentUseCase: rechaza por solapamiento de horario (409 Conflict)', async () => {
  // El solapamiento se comprueba de forma atómica al insertar: el repositorio lo rechaza.
  const mockRepo = {
    referencesBelongToOrganization: async () => true,
    hasOverlap: async () => { throw new Error('la comprobación previa no atómica ya no se usa'); },
    create: async () => { throw AppointmentErrors.practitionerOverlap(); },
  };
  const useCase = new CreateAppointmentUseCase(mockRepo, practitionerDirectory({ [actor]: [branchId] }));

  await assert.rejects(
    useCase.execute({
      organizationId,
      branchId,
      authorizedBranchIds: [branchId],
      patientId: randomUUID(),
      practitionerMembershipId: actor,
      scheduledStartAt: new Date('2026-11-01T09:00:00Z'),
      scheduledEndAt: new Date('2026-11-01T09:30:00Z'),
      createdByMembershipId: actor,
    }),
    (error) => {
      assert.equal(error.status, 409);
      assert.equal(error.code, 'APPOINTMENT_PRACTITIONER_OVERLAP');
      assert.equal(error.message, 'El profesional ya cuenta con una cita programada en ese rango de horario.');
      return true;
    },
  );
});

test('CreateAppointmentUseCase: crea exitosamente cita con paciente', async () => {
  const patientId = randomUUID();
  let savedAppointment = null;

  const mockRepo = {
    referencesBelongToOrganization: async (params) => {
      assert.equal(params.organizationId, organizationId);
      assert.equal(params.patientId, patientId);
      assert.equal('serviceIds' in params, false);
      return true;
    },
    hasOverlap: async () => false,
    create: async (appt) => {
      savedAppointment = appt;
      return appt;
    },
  };

  const useCase = new CreateAppointmentUseCase(mockRepo, practitionerDirectory({ [actor]: [branchId] }));
  const result = await useCase.execute({
    organizationId,
    branchId,
    authorizedBranchIds: [branchId],
    patientId,
    practitionerMembershipId: actor,
    scheduledStartAt: new Date('2026-11-01T14:00:00Z'),
    scheduledEndAt: new Date('2026-11-01T15:00:00Z'),
    reason: 'Profilaxis dental y sellantes',
    notes: 'Alergia a la penicilina',
    createdByMembershipId: actor,
  });

  assert.ok(result);
  assert.equal(result.patientId, patientId);
  assert.equal(result.personId, null);
  assert.equal(result.status, 'SCHEDULED');
  assert.equal(result.reason, 'Profilaxis dental y sellantes');
  assert.equal(result.notes, 'Alergia a la penicilina');
  assert.equal(savedAppointment, result);
});

// ============================================================================
// 3. PRESENTATION DTO TESTS: CreateAppointmentDto
// ============================================================================

test('CreateAppointmentDto: valida UUIDs obligatorios y formato ISO8601 de fechas', async () => {
  // DTO con errores múltiples
  const invalidDto = plainToInstance(CreateAppointmentDto, {
    branchId: 'no-es-uuid',
    practitionerMembershipId: 'tampoco-es-uuid',
    scheduledStartAt: 'fecha-completamente-invalida', // no ISO8601
    scheduledEndAt: 'mañana a las 11', // texto libre inválido
  });

  const errors = await validate(invalidDto);
  assert.ok(errors.some((e) => e.property === 'branchId'));
  assert.ok(errors.some((e) => e.property === 'practitionerMembershipId'));
  assert.ok(errors.some((e) => e.property === 'scheduledStartAt'));
  assert.ok(errors.some((e) => e.property === 'scheduledEndAt'));

  // DTO válido con paciente
  const validDtoPatient = plainToInstance(CreateAppointmentDto, {
    branchId: randomUUID(),
    patientId: randomUUID(),
    practitionerMembershipId: randomUUID(),
    scheduledStartAt: '2026-11-01T09:00:00.000Z',
    scheduledEndAt: '2026-11-01T09:45:00.000Z',
    reason: 'Evaluación inicial',
    notes: 'Primera visita',
  });
  const validErrors1 = await validate(validDtoPatient);
  assert.equal(validErrors1.length, 0);

  // DTO válido con persona de contacto
  const validDtoPerson = plainToInstance(CreateAppointmentDto, {
    branchId: randomUUID(),
    personId: randomUUID(),
    practitionerMembershipId: randomUUID(),
    scheduledStartAt: '2026-11-01T15:00:00.000Z',
    scheduledEndAt: '2026-11-01T15:30:00.000Z',
  });
  const validErrors2 = await validate(validDtoPerson);
  assert.equal(validErrors2.length, 0);
});

test('CreateAppointmentDto: valida exitosamente UUIDs v7 canónicos (018f..., 01a043d0-...) sin arrojar 400', async () => {
  const v7Dto = plainToInstance(CreateAppointmentDto, {
    branchId: '01a043d0-05e1-77ce-b3fe-aeccb845bbf0',
    patientId: '018f0000-0000-7000-8000-000000000001',
    practitionerMembershipId: '018f0000-0000-7000-8000-000000000003',
    treatmentId: '018f0000-0000-7000-8000-000000000099',
    scheduledStartAt: '2026-11-05T09:00:00.000Z',
    scheduledEndAt: '2026-11-05T10:00:00.000Z',
    reason: 'Consulta de ortodoncia',
    notes: 'Validación UUIDv7 canónico',
  });

  const errors = await validate(v7Dto);
  assert.equal(errors.length, 0, JSON.stringify(errors.map((e) => ({ prop: e.property, constraints: e.constraints }))));
});


// ============================================================================
// 4. OPTIONAL PRACTITIONER TESTS (HAG-44); los servicios se retiraron en HAG-95
// ============================================================================

test('Appointment Entity: permite practitionerMembershipId nulo u omitido', () => {
  const patientId = randomUUID();
  const apptWithoutDoctor = new Appointment({
    organizationId,
    branchId,
    patientId,
    scheduledStartAt: new Date('2026-11-05T09:00:00Z'),
    scheduledEndAt: new Date('2026-11-05T09:30:00Z'),
    createdByMembershipId: actor,
  });

  assert.equal(apptWithoutDoctor.practitionerMembershipId, null);
  assert.equal(apptWithoutDoctor.status, 'SCHEDULED');

  const personId = randomUUID();
  const apptWithPersonNoDoctor = new Appointment({
    organizationId,
    branchId,
    personId,
    practitionerMembershipId: null,
    scheduledStartAt: new Date('2026-11-05T10:00:00Z'),
    scheduledEndAt: new Date('2026-11-05T10:30:00Z'),
    createdByMembershipId: actor,
  });

  assert.equal(apptWithPersonNoDoctor.practitionerMembershipId, null);
  assert.equal(apptWithPersonNoDoctor.personId, personId);
  assert.equal(apptWithPersonNoDoctor.patientId, null);
});

test('CreateAppointmentUseCase: crea exitosamente cita con solo { branchId, patientId, scheduledStartAt, scheduledEndAt } (sin doctor ni servicios)', async () => {
  const patientId = randomUUID();
  let savedAppt = null;

  const mockRepo = {
    referencesBelongToOrganization: async (params) => {
      assert.equal(params.organizationId, organizationId);
      assert.equal(params.patientId, patientId);
      assert.equal('serviceIds' in params, false);
      return true;
    },
    hasOverlap: async () => {
      throw new Error('hasOverlap no debe ejecutarse si no hay profesional asignado');
    },
    create: async (appt) => {
      savedAppt = appt;
      return appt;
    },
  };

  const useCase = new CreateAppointmentUseCase(mockRepo, practitionerDirectory({}));
  const result = await useCase.execute({
    organizationId,
    branchId,
    authorizedBranchIds: [branchId],
    patientId,
    scheduledStartAt: new Date('2026-11-05T09:00:00Z'),
    scheduledEndAt: new Date('2026-11-05T09:30:00Z'),
    createdByMembershipId: actor,
  });

  assert.ok(result);
  assert.equal(result.patientId, patientId);
  assert.equal(result.personId, null);
  assert.equal(result.practitionerMembershipId, null);
  assert.equal(savedAppt, result);
});

test('CreateAppointmentUseCase: crea exitosamente cita con solo { branchId, personId, scheduledStartAt, scheduledEndAt } (contacto rápido sin doctor ni servicios)', async () => {
  const personId = randomUUID();
  let savedAppt = null;

  const mockRepo = {
    referencesBelongToOrganization: async (params) => {
      assert.equal(params.organizationId, organizationId);
      assert.equal(params.personId, personId);
      assert.equal('serviceIds' in params, false);
      return true;
    },
    hasOverlap: async () => false,
    create: async (appt) => {
      savedAppt = appt;
      return appt;
    },
  };

  const useCase = new CreateAppointmentUseCase(mockRepo, practitionerDirectory({}));
  const result = await useCase.execute({
    organizationId,
    branchId,
    authorizedBranchIds: [branchId],
    personId,
    practitionerMembershipId: null,
    scheduledStartAt: new Date('2026-11-05T11:00:00Z'),
    scheduledEndAt: new Date('2026-11-05T11:30:00Z'),
    createdByMembershipId: actor,
  });

  assert.ok(result);
  assert.equal(result.personId, personId);
  assert.equal(result.patientId, null);
  assert.equal(result.practitionerMembershipId, null);
  assert.equal(savedAppt, result);
});

test('CreateAppointmentDto: valida exitosamente payload mínimo con solo { branchId, patientId, scheduledStartAt, scheduledEndAt } (HTTP 201)', async () => {
  const minimalDtoPatient = plainToInstance(CreateAppointmentDto, {
    branchId: randomUUID(),
    patientId: randomUUID(),
    scheduledStartAt: '2026-11-05T09:00:00.000Z',
    scheduledEndAt: '2026-11-05T09:30:00.000Z',
  });

  const errorsPatient = await validate(minimalDtoPatient);
  assert.equal(errorsPatient.length, 0, JSON.stringify(errorsPatient));

  const minimalDtoPerson = plainToInstance(CreateAppointmentDto, {
    branchId: randomUUID(),
    personId: randomUUID(),
    scheduledStartAt: '2026-11-05T10:00:00.000Z',
    scheduledEndAt: '2026-11-05T10:30:00.000Z',
  });

  const errorsPerson = await validate(minimalDtoPerson);
  assert.equal(errorsPerson.length, 0, JSON.stringify(errorsPerson));
});

test('Appointment Entity: soporta y serializa en toJSON() patientName, patientPhone, personName y personPhone, sin serviceName', () => {
  const patientId = randomUUID();
  const appt = new Appointment({
    organizationId,
    branchId,
    patientId,
    createdByMembershipId: actor,
    scheduledStartAt: new Date('2026-11-05T09:00:00Z'),
    scheduledEndAt: new Date('2026-11-05T09:30:00Z'),
    patientName: 'Carlos Gardel',
    patientPhone: '+591 70012345',
  });

  assert.equal(appt.patientName, 'Carlos Gardel');
  assert.equal(appt.patientPhone, '+591 70012345');
  assert.equal('serviceName' in appt, false);
  assert.equal(appt.personName, null);
  assert.equal(appt.personPhone, null);

  const json = JSON.parse(JSON.stringify(appt));
  assert.equal(json.patientName, 'Carlos Gardel');
  assert.equal(json.patientPhone, '+591 70012345');
  assert.equal('serviceName' in json, false);
  assert.equal(json.personName, null);
  assert.equal(json.personPhone, null);
  assert.equal(json.status, 'SCHEDULED');
});

test('PrismaAppointmentRepository: findByFilters y findById enriquecen citas con Paciente y Persona sin consultar servicios', async () => {
  const patientId = randomUUID();
  const personId = randomUUID();
  const appt1Id = randomUUID();
  const appt2Id = randomUUID();

  const fakeRows = [
    {
      id: appt1Id,
      organizationId,
      branchId,
      patientId,
      personId: null,
      practitionerMembershipId: null,
      treatmentId: null,
      scheduledStartAt: new Date('2026-11-05T09:00:00Z'),
      scheduledEndAt: new Date('2026-11-05T09:30:00Z'),
      status: 'SCHEDULED',
      reason: 'Revisión',
      notes: null,
      createdByMembershipId: actor,
      updatedByMembershipId: null,
      rowVersion: 1,
      canceledAt: null,
      canceledByMembershipId: null,
      cancellationReason: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    {
      id: appt2Id,
      organizationId,
      branchId,
      patientId: '',
      personId,
      practitionerMembershipId: null,
      treatmentId: null,
      scheduledStartAt: new Date('2026-11-05T10:00:00Z'),
      scheduledEndAt: new Date('2026-11-05T10:30:00Z'),
      status: 'CONFIRMED',
      reason: 'Urgencia',
      notes: null,
      createdByMembershipId: actor,
      updatedByMembershipId: null,
      rowVersion: 1,
      canceledAt: null,
      canceledByMembershipId: null,
      cancellationReason: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  ];

  const fail = (name) => () => { throw new Error(`no debe consultar ${name}`); };
  // Pacientes y personas de la organización: el repositorio solo debe pedir los presentes.
  const patients = [
    { id: patientId, organizationId, firstName: 'Ana', lastName: 'Gomez', phone: '+591 71122334' },
    { id: randomUUID(), organizationId, firstName: 'Sin', lastName: 'Cita', phone: null },
  ];
  const persons = [
    { id: personId, organizationId, firstName: 'Beto', lastName: 'Perez', phone: '+591 75566778' },
  ];
  const fakePrisma = {
    orm: {
      dentistry: {
        Appointment: collection(fakeRows),
        // HAG-95: el repositorio ya no lee servicios; si lo intentara, el test falla.
        AppointmentService: { where: fail('AppointmentService') },
        Patient: collection(patients),
        Person: collection(persons),
        DentalService: { where: fail('DentalService') },
      },
    },
  };

  const repository = new PrismaAppointmentRepository(fakePrisma);

  // 1. findByFilters
  const list = await repository.findByFilters({
    organizationId,
    authorizedBranchIds: [branchId],
  });

  assert.equal(list.length, 2);

  // IA-06. La disponibilidad también necesita citas iniciadas antes del rango.
  const window = {
    organizationId, authorizedBranchIds: [branchId],
    startDate: new Date('2026-11-05T10:15:00Z'), endDate: new Date('2026-11-05T10:45:00Z'),
  };
  assert.ok(!(await repository.findByFilters(window)).some(row => row.id === appt2Id));
  assert.ok((await repository.findByFilters({ ...window, overlaps: true })).some(row => row.id === appt2Id));
  assert.ok(!(await repository.findByFilters({ ...window, overlaps: true,
    startDate: new Date('2026-11-05T10:30:00Z') })).some(row => row.id === appt2Id));

  // Cita 1: Paciente
  const apt1 = list.find((a) => a.id === appt1Id);
  assert.ok(apt1);
  assert.equal(apt1.patientName, 'Ana Gomez');
  assert.equal(apt1.patientPhone, '+591 71122334');
  assert.equal(apt1.personName, null);
  assert.equal(apt1.serviceName, undefined);

  // Cita 2: Persona
  const apt2 = list.find((a) => a.id === appt2Id);
  assert.ok(apt2);
  assert.equal(apt2.personName, 'Beto Perez');
  assert.equal(apt2.personPhone, '+591 75566778');
  assert.equal(apt2.patientName, null);
  assert.equal(apt2.serviceName, undefined);

  // 2. findById
  const single1 = await repository.findById(appt1Id, organizationId);
  assert.ok(single1);
  assert.equal(single1.patientName, 'Ana Gomez');
  assert.equal(single1.patientPhone, '+591 71122334');
  assert.equal(single1.serviceName, undefined);

  const single2 = await repository.findById(appt2Id, organizationId);
  assert.ok(single2);
  assert.equal(single2.personName, 'Beto Perez');
  assert.equal(single2.personPhone, '+591 75566778');
  assert.equal(single2.serviceName, undefined);
});

test('ListAppointmentsUseCase: un rango explícito no puede superar 92 días', async () => {
  const { ListAppointmentsUseCase } = await import(
    '../dist/modules/appointment/application/use-case/list-appointments.use-case.js'
  );
  let calls = 0;
  const useCase = new ListAppointmentsUseCase({ findByFilters: async () => { calls++; return []; } });
  const base = { organizationId, authorizedBranchIds: [branchId] };
  // Semana y mes de la agenda: permitidos.
  await useCase.execute({ ...base, startDate: new Date('2026-11-01T04:00:00Z'), endDate: new Date('2026-11-08T03:59:59.999Z') });
  await useCase.execute({ ...base, startDate: new Date('2026-11-01T00:00:00Z'), endDate: new Date('2027-02-01T00:00:00Z') });
  await assert.rejects(
    useCase.execute({ ...base, startDate: new Date('2026-01-01T00:00:00Z'), endDate: new Date('2026-12-31T00:00:00Z') }),
    (error) => error.getStatus() === 400 && error.getResponse().code === 'APPOINTMENT_RANGE_TOO_LARGE',
  );
  assert.equal(calls, 2);
});
