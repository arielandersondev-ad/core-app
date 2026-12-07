import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PrismaAppointmentRepository } from '../dist/modules/appointment/infrastructure/prisma-appointment.repository.js';
import { Appointment } from '../dist/modules/appointment/domain/entities/appointment.entity.js';
import { AppointmentController } from '../dist/modules/appointment/presentation/http/appointment.controller.js';
import { CreateAppointmentUseCase } from '../dist/modules/appointment/application/use-case/create-appointment.use-case.js';
import { CreateAppointmentDto } from '../dist/modules/appointment/presentation/dto/create-appointment.dto.js';
import { ConflictException } from '@nestjs/common';
import { collection, withTransactions } from './support/in-memory-orm.mjs';

const organizationId = randomUUID();
const otherOrgId = randomUUID();
const branchId = randomUUID();
const practitionerId = randomUUID();
const otherPractitionerId = randomUUID();
const actorId = randomUUID();

// ============================================================================
// 1. REPOSITORY INTEGRATION: hasOverlap exhaustivo (Matriz temporal y de seguridad)
// ============================================================================

test('PrismaAppointmentRepository: matriz exhaustiva de solapamiento temporal y aislamiento', async () => {
  const existingApptId = randomUUID();
  const canceledApptId = randomUUID();
  const baseStart = new Date('2026-11-01T10:00:00Z');
  const baseEnd = new Date('2026-11-01T11:00:00Z');

  // Repositorio en memoria que simula la tabla de Appointments de Prisma
  const appointmentsTable = [
    {
      id: existingApptId,
      organizationId,
      branchId,
      practitionerMembershipId: practitionerId,
      scheduledStartAt: baseStart,
      scheduledEndAt: baseEnd,
      status: 'SCHEDULED',
    },
    {
      id: canceledApptId,
      organizationId,
      branchId,
      practitionerMembershipId: practitionerId,
      scheduledStartAt: new Date('2026-11-01T12:00:00Z'),
      scheduledEndAt: new Date('2026-11-01T13:00:00Z'),
      status: 'CANCELED', // cancelada no bloquea el horario
    },
    {
      id: randomUUID(),
      organizationId,
      branchId,
      practitionerMembershipId: otherPractitionerId, // otro odontólogo en el mismo consultorio
      scheduledStartAt: baseStart,
      scheduledEndAt: baseEnd,
      status: 'CONFIRMED',
    },
    {
      id: randomUUID(),
      organizationId: otherOrgId, // otra clínica (tenant diferente)
      branchId: randomUUID(),
      practitionerMembershipId: practitionerId,
      scheduledStartAt: baseStart,
      scheduledEndAt: baseEnd,
      status: 'SCHEDULED',
    },
  ];

  // El repositorio filtra en la consulta; el doble aplica esos filtros en memoria.
  const fakePrisma = { orm: { dentistry: { Appointment: collection(appointmentsTable) } } };

  const repository = new PrismaAppointmentRepository(fakePrisma);

  // Caso 1: Rango idéntico -> SOLAPA
  assert.equal(
    await repository.hasOverlap({
      organizationId,
      branchId,
      practitionerMembershipId: practitionerId,
      scheduledStartAt: new Date('2026-11-01T10:00:00Z'),
      scheduledEndAt: new Date('2026-11-01T11:00:00Z'),
    }),
    true,
  );

  // Caso 2: Solapamiento parcial al inicio (09:30 - 10:30) -> SOLAPA
  assert.equal(
    await repository.hasOverlap({
      organizationId,
      branchId,
      practitionerMembershipId: practitionerId,
      scheduledStartAt: new Date('2026-11-01T09:30:00Z'),
      scheduledEndAt: new Date('2026-11-01T10:30:00Z'),
    }),
    true,
  );

  // Caso 3: Solapamiento parcial al final (10:30 - 11:30) -> SOLAPA
  assert.equal(
    await repository.hasOverlap({
      organizationId,
      branchId,
      practitionerMembershipId: practitionerId,
      scheduledStartAt: new Date('2026-11-01T10:30:00Z'),
      scheduledEndAt: new Date('2026-11-01T11:30:00Z'),
    }),
    true,
  );

  // Caso 4: Contenido adentro (10:15 - 10:45) -> SOLAPA
  assert.equal(
    await repository.hasOverlap({
      organizationId,
      branchId,
      practitionerMembershipId: practitionerId,
      scheduledStartAt: new Date('2026-11-01T10:15:00Z'),
      scheduledEndAt: new Date('2026-11-01T10:45:00Z'),
    }),
    true,
  );

  // Caso 5: Envolvente afuera (09:00 - 12:00) -> SOLAPA
  assert.equal(
    await repository.hasOverlap({
      organizationId,
      branchId,
      practitionerMembershipId: practitionerId,
      scheduledStartAt: new Date('2026-11-01T09:00:00Z'),
      scheduledEndAt: new Date('2026-11-01T12:00:00Z'),
    }),
    true,
  );

  // Caso 6: Adyacente previo estricto (09:00 - 10:00) -> NO SOLAPA
  assert.equal(
    await repository.hasOverlap({
      organizationId,
      branchId,
      practitionerMembershipId: practitionerId,
      scheduledStartAt: new Date('2026-11-01T09:00:00Z'),
      scheduledEndAt: new Date('2026-11-01T10:00:00Z'),
    }),
    false,
  );

  // Caso 7: Adyacente posterior estricto (11:00 - 12:00) -> NO SOLAPA
  assert.equal(
    await repository.hasOverlap({
      organizationId,
      branchId,
      practitionerMembershipId: practitionerId,
      scheduledStartAt: new Date('2026-11-01T11:00:00Z'),
      scheduledEndAt: new Date('2026-11-01T12:00:00Z'),
    }),
    false,
  );

  // Caso 8: Rango separado / disjunto (14:00 - 15:00) -> NO SOLAPA
  assert.equal(
    await repository.hasOverlap({
      organizationId,
      branchId,
      practitionerMembershipId: practitionerId,
      scheduledStartAt: new Date('2026-11-01T14:00:00Z'),
      scheduledEndAt: new Date('2026-11-01T15:00:00Z'),
    }),
    false,
  );

  // Caso 9: Rango ocupado por cita cancelada (12:00 - 13:00) -> NO SOLAPA (horario liberado)
  assert.equal(
    await repository.hasOverlap({
      organizationId,
      branchId,
      practitionerMembershipId: practitionerId,
      scheduledStartAt: new Date('2026-11-01T12:15:00Z'),
      scheduledEndAt: new Date('2026-11-01T12:45:00Z'),
    }),
    false,
  );

  // Caso 10: Excluir id propio (reprogramación de cita existente sobre su mismo horario) -> NO SOLAPA
  assert.equal(
    await repository.hasOverlap({
      organizationId,
      branchId,
      practitionerMembershipId: practitionerId,
      scheduledStartAt: baseStart,
      scheduledEndAt: baseEnd,
      excludeAppointmentId: existingApptId,
    }),
    false,
  );

  // Caso 11: Mismo horario pero con OTRO odontólogo -> NO SOLAPA para este profesional
  assert.equal(
    await repository.hasOverlap({
      organizationId,
      branchId,
      practitionerMembershipId: randomUUID(), // profesional sin citas
      scheduledStartAt: baseStart,
      scheduledEndAt: baseEnd,
    }),
    false,
  );

  // Caso 12: Mismo horario en OTRA organización -> NO SOLAPA (aislamiento tenant)
  assert.equal(
    await repository.hasOverlap({
      organizationId: randomUUID(),
      branchId,
      practitionerMembershipId: practitionerId,
      scheduledStartAt: baseStart,
      scheduledEndAt: baseEnd,
    }),
    false,
  );
});

// ============================================================================
// 2. REPOSITORY INTEGRATION: referencesBelongToOrganization (Multi-tenant check)
// ============================================================================

test('PrismaAppointmentRepository: valida aislamiento y estado activo de todas las referencias', async () => {
  const patientId = randomUUID();
  const deletedPatientId = randomUUID();
  const personId = randomUUID();
  const deletedPersonId = randomUUID();
  const treatmentId = randomUUID();

  const fakePrisma = {
    orm: {
      dentistry: {
        Patient: {
          first: async (filter) => {
            if (filter.id === patientId && filter.organizationId === organizationId && filter.deletedAt === null) {
              return { id: patientId, organizationId };
            }
            if (filter.id === deletedPatientId && filter.deletedAt === null) {
              return null; // eliminado lógicamente
            }
            return null;
          },
        },
        Person: {
          first: async (filter) => {
            if (filter.id === personId && filter.organizationId === organizationId && filter.deletedAt === null) {
              return { id: personId, organizationId };
            }
            if (filter.id === deletedPersonId && filter.deletedAt === null) {
              return null; // eliminado
            }
            return null;
          },
        },
        // HAG-95: las citas ya no validan servicios.
        DentalService: { first: async () => { throw new Error('no debe consultar DentalService'); } },
        Treatment: {
          first: async (filter) => {
            if (
              filter.id === treatmentId &&
              filter.organizationId === organizationId &&
              filter.patientId === patientId
            ) {
              return { id: treatmentId, organizationId, patientId };
            }
            return null;
          },
        },
      },
    },
  };

  const repository = new PrismaAppointmentRepository(fakePrisma);

  // Caso Válido: Paciente + tratamiento propio
  const valid = await repository.referencesBelongToOrganization({
    organizationId,
    patientId,
    treatmentId,
  });
  assert.equal(valid, true);

  // Rechazo: Paciente eliminado
  const invalidDeletedPatient = await repository.referencesBelongToOrganization({
    organizationId,
    patientId: deletedPatientId,
  });
  assert.equal(invalidDeletedPatient, false);

  // Rechazo: Paciente de otra organización
  const invalidOtherOrgPatient = await repository.referencesBelongToOrganization({
    organizationId: otherOrgId,
    patientId,
  });
  assert.equal(invalidOtherOrgPatient, false);

  // Válido: Persona de contacto válida sin paciente
  const validPerson = await repository.referencesBelongToOrganization({
    organizationId,
    personId,
  });
  assert.equal(validPerson, true);

  // Rechazo: Persona eliminada
  const invalidDeletedPerson = await repository.referencesBelongToOrganization({
    organizationId,
    personId: deletedPersonId,
  });
  assert.equal(invalidDeletedPerson, false);

  // Rechazo: Tratamiento indicado para persona sin paciente formal
  const invalidTreatmentForPerson = await repository.referencesBelongToOrganization({
    organizationId,
    personId,
    treatmentId,
  });
  assert.equal(invalidTreatmentForPerson, false);
});

// ============================================================================
// 3. REPOSITORY INTEGRATION: create() atómico sin AppointmentService (HAG-95)
// ============================================================================

test('PrismaAppointmentRepository: create() persiste la cita en transacción sin escribir AppointmentService', async () => {
  const patientId = randomUUID();
  let createdAppointmentRow = null;

  const appointments = [];
  const fakePrisma = withTransactions({
    orm: {
      dentistry: {
        Appointment: Object.assign(collection(appointments, () => ({ rowVersion: 1 })), {
          create: async (data) => {
            createdAppointmentRow = await collection(appointments, () => ({ rowVersion: 1 })).create(data);
            return createdAppointmentRow;
          },
        }),
        AppointmentService: { create: async () => { throw new Error('no debe crear AppointmentService'); } },
      },
    },
  });

  const repository = new PrismaAppointmentRepository(fakePrisma);
  const apptToCreate = new Appointment({
    organizationId,
    branchId,
    patientId,
    practitionerMembershipId: practitionerId,
    scheduledStartAt: new Date('2026-11-01T15:00:00Z'),
    scheduledEndAt: new Date('2026-11-01T15:30:00Z'),
    reason: 'Limpieza dental',
    notes: 'Confirmada por llamada',
    createdByMembershipId: actorId,
  });

  const created = await repository.create(apptToCreate);

  assert.ok(created);
  assert.equal(created.organizationId, organizationId);
  assert.equal(created.patientId, patientId);
  assert.equal(created.status, 'SCHEDULED');
  assert.equal(createdAppointmentRow.patientId, patientId);
  assert.equal('services' in created.toJSON(), false);
  // Con profesional, la inserción bloquea su agenda dentro de la transacción.
  assert.deepEqual(fakePrisma.locks, [
    `dentistry:appointment-schedule:${organizationId}:${practitionerId}`,
  ]);
});

// ============================================================================
// 4. CONTROLLER INTEGRATION: AppointmentController HTTP & Principal mapping
// ============================================================================

test('AppointmentController: mapea claims del DentistryPrincipal y pasa al UseCase', async () => {
  const principal = {
    membershipId: actorId,
    organizationId,
    branchIds: [branchId],
    permissions: ['dentistry:appointments:create'],
  };

  let receivedCommand = null;
  const mockUseCase = {
    execute: async (cmd) => {
      receivedCommand = cmd;
      return new Appointment({
        ...cmd,
        id: randomUUID(),
      });
    },
  };

  const controller = new AppointmentController(
    mockUseCase,
    {}, // listAppointmentsUseCase
    {}, // getAppointmentByIdUseCase
    {}, // updateAppointmentStatusUseCase
    {}, // cancelAppointmentUseCase
  );

  const dto = {
    branchId,
    patientId: randomUUID(),
    practitionerMembershipId: actorId,
    // Campo de un cliente antiguo: el controlador ya no lo reenvía (HAG-95).
    serviceIds: [randomUUID()],
    scheduledStartAt: '2026-11-01T09:00:00.000Z',
    scheduledEndAt: '2026-11-01T09:30:00.000Z',
    reason: 'Revisión periódica',
    notes: 'Paciente acude puntual',
  };

  const result = await controller.create(principal, dto);

  assert.ok(result);
  assert.equal(receivedCommand.organizationId, principal.organizationId);
  assert.deepEqual(receivedCommand.authorizedBranchIds, principal.branchIds);
  assert.equal(receivedCommand.branchId, dto.branchId);
  assert.equal(receivedCommand.createdByMembershipId, principal.membershipId);
  assert.ok(receivedCommand.scheduledStartAt instanceof Date);
  assert.ok(receivedCommand.scheduledEndAt instanceof Date);
  assert.equal(receivedCommand.reason, dto.reason);
  assert.equal(receivedCommand.notes, dto.notes);
  assert.equal('serviceIds' in receivedCommand, false);
});

// ============================================================================
// 5. CONCURRENCIA: comprobación + inserción atómicas por profesional
// ============================================================================
// PGlite es una sola sesión de PostgreSQL: pg_advisory_xact_lock es reentrante
// en ella y no puede bloquear una segunda transacción, así que la carrera real
// se cubre con un doble cuyo bloqueo consultivo espera como el de PostgreSQL.

test('PrismaAppointmentRepository: de dos creaciones simultáneas solapadas solo una gana', async () => {
  const rows = [];
  let pendingReads = 0;
  const table = collection(rows, () => ({ rowVersion: 1 }));
  // Cada lectura cede el turno para que, sin bloqueo, ambas transacciones lean antes de insertar.
  const slowTable = {
    ...table,
    where: (filter) => {
      const query = table.where(filter);
      const wrap = (q) => ({
        ...q,
        where: (f) => wrap(q.where(f)),
        first: async (...args) => {
          pendingReads++;
          await new Promise((resolve) => setTimeout(resolve, 10));
          return q.first(...args);
        },
      });
      return wrap(query);
    },
  };
  const prisma = withTransactions({ orm: { dentistry: { Appointment: slowTable } } });
  const repository = new PrismaAppointmentRepository(prisma);
  const appointment = (practitionerMembershipId) =>
    new Appointment({
      organizationId,
      branchId,
      patientId: randomUUID(),
      practitionerMembershipId,
      scheduledStartAt: new Date('2026-11-02T10:00:00Z'),
      scheduledEndAt: new Date('2026-11-02T10:30:00Z'),
      createdByMembershipId: actorId,
    });

  const results = await Promise.allSettled([
    repository.create(appointment(practitionerId)),
    repository.create(appointment(practitionerId)),
  ]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  const [rejected] = results.filter((r) => r.status === 'rejected');
  assert.equal(rejected.reason.getStatus(), 409);
  assert.equal(rejected.reason.getResponse().code, 'APPOINTMENT_PRACTITIONER_OVERLAP');
  assert.equal(rows.length, 1);
  assert.equal(pendingReads, 2);

  // Profesionales distintos no se bloquean ni se rechazan entre sí.
  const parallel = await Promise.allSettled([
    repository.create(appointment(otherPractitionerId)),
    repository.create(appointment(randomUUID())),
  ]);
  assert.ok(parallel.every((r) => r.status === 'fulfilled'));
  assert.equal(rows.length, 3);
});
