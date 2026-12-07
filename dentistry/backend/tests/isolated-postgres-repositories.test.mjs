import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

/**
 * Repositorios Prisma reales contra PostgreSQL en memoria (PGlite) con el
 * contrato de @app/db. Nunca lee DATABASE_URL ni toca una base desplegada.
 */
const repoRoot = new URL('../../../', import.meta.url);
Object.assign(process.env, {
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://isolated:isolated@127.0.0.1:1/never_connect',
});
const require = createRequire(import.meta.url);
const { types } = require('pg');
const { default: postgres } = await import('@prisma/orm-postgres/runtime');
const { isolatedPostgres } = await import(
  new URL('packages/db/tests/support/isolated-postgres.mjs', repoRoot).href
);
const contract = JSON.parse(
  readFileSync(new URL('packages/db/src/prisma/generated/contract.json', repoRoot), 'utf8'),
);
const { PrismaClinicalFileRepository } = await import(
  '../dist/modules/clinical-file/infrastructure/prisma-clinical-file.repository.js'
);
const { PrismaAppointmentRepository } = await import(
  '../dist/modules/appointment/infrastructure/prisma-appointment.repository.js'
);
const { PrismaPersonRepository } = await import(
  '../dist/modules/person/infrastructure/prisma-person.repository.js'
);
const { TimeZoneResolver } = await import('../dist/common/infrastructure/time-zone.resolver.js');
const { Appointment } = await import('../dist/modules/appointment/domain/entities/appointment.entity.js');
const { MAX_APPOINTMENT_ROWS } = await import('../dist/modules/appointment/application/appointment.errors.js');

test('repositorios contra PostgreSQL aislado', { timeout: 120_000 }, async (t) => {
  const isolated = await isolatedPostgres(contract, types);
  t.after(() => isolated.close());
  // Sin grafo de migraciones en el fixture: no hay marker que verificar.
  const db = postgres({
    contractJson: contract,
    binding: { kind: 'pgClient', client: isolated.client },
    verifyMarker: false,
  });
  const dentistry = db.orm.dentistry;
  const organizationId = randomUUID();
  const actor = randomUUID();
  const branchA = randomUUID();
  const branchB = randomUUID();
  const patient = await dentistry.Patient.create({
    organizationId,
    firstName: 'Ana',
    lastName: 'Pérez',
    createdByMembershipId: actor,
  });

  await t.test('la galería solo muestra archivos sin atención o de sucursales autorizadas', async () => {
    const encounter = (branchId) =>
      dentistry.ClinicalEncounter.create({
        organizationId,
        patientId: patient.id,
        branchId,
        practitionerMembershipId: actor,
        createdByMembershipId: actor,
        startedAt: new Date(),
        status: 'IN_PROGRESS',
      });
    const inA = await encounter(branchA);
    const inB = await encounter(branchB);
    const file = (clinicalEncounterId) =>
      dentistry.ClinicalFile.create({
        organizationId,
        patientId: patient.id,
        clinicalEncounterId,
        category: 'DOCUMENT',
        storageProvider: 'BACKBLAZE_B2',
        bucket: 'test',
        objectKey: randomUUID(),
        originalFilename: 'a.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 1,
        uploadStatus: 'READY',
        uploadedByMembershipId: actor,
        uploadedAt: new Date(),
      });
    const loose = await file(null);
    const ofA = await file(inA.id);
    const ofB = await file(inB.id);

    const repository = new PrismaClinicalFileRepository(db);
    const visible = async (authorizedBranchIds, extra = {}) =>
      (
        await repository.findPage({ organizationId, patientId: patient.id, authorizedBranchIds, ...extra })
      ).items.map((item) => item.id).sort();
    assert.deepEqual(await visible([branchA]), [loose.id, ofA.id].sort());
    assert.deepEqual(await visible([branchA, branchB]), [loose.id, ofA.id, ofB.id].sort());
    assert.deepEqual(await visible([]), [loose.id]);
    assert.deepEqual(await visible([branchB], { clinicalEncounterId: inB.id }), [ofB.id]);
    const page = await repository.findPage({ organizationId, patientId: patient.id, authorizedBranchIds: [branchB] });
    assert.equal(page.pagination.totalItems, 2, 'el total usa el mismo alcance');
  });

  // ---- Agenda -----------------------------------------------------------
  const core = db.orm.core;
  const organization = await core.Organization.create({ name: 'Clínica', country: 'BO', timezone: 'America/La_Paz' });
  const laPaz = await core.Branch.create({
    organizationId: organization.id, name: 'La Paz', country: 'BO', timezone: 'America/La_Paz',
  });
  const lima = await core.Branch.create({
    organizationId: organization.id, name: 'Lima', country: 'PE', timezone: 'America/Lima',
  });
  const orgId = organization.id;
  const dentist = randomUUID();
  const otherDentist = randomUUID();
  const owner = await dentistry.Patient.create({
    organizationId: orgId, firstName: 'Luis', lastName: 'Rojas', phone: ' 71234567 ', createdByMembershipId: actor,
  });
  const other = await dentistry.Patient.create({
    organizationId: orgId, firstName: 'Eva', lastName: 'Soto', createdByMembershipId: actor,
  });
  const appointments = new PrismaAppointmentRepository(db, new TimeZoneResolver(db));
  const schedule = (overrides) =>
    appointments.create(
      new Appointment({
        organizationId: orgId,
        branchId: laPaz.id,
        patientId: owner.id,
        practitionerMembershipId: dentist,
        createdByMembershipId: actor,
        ...overrides,
      }),
    );
  const at = (iso, minutes = 30) => ({
    scheduledStartAt: new Date(iso),
    scheduledEndAt: new Date(new Date(iso).getTime() + minutes * 60_000),
  });

  await t.test('crear rechaza en la transacción un horario solapado del mismo profesional', async () => {
    await schedule(at('2026-11-22T14:00:00Z', 60));
    await assert.rejects(schedule(at('2026-11-22T14:30:00Z')), (error) => {
      assert.equal(error.getStatus(), 409);
      assert.equal(error.getResponse().code, 'APPOINTMENT_PRACTITIONER_OVERLAP');
      return true;
    });
    // Contiguas no solapan; otro profesional sí puede.
    await schedule(at('2026-11-22T15:00:00Z'));
    await schedule({ ...at('2026-11-22T14:30:00Z'), practitionerMembershipId: otherDentist });
    const overlapping = await dentistry.Appointment.where({ organizationId: orgId, practitionerMembershipId: dentist }).all();
    assert.equal(overlapping.length, 2);
  });

  await t.test('hasOverlap consulta el rango en SQL e ignora canceladas y la propia cita', async () => {
    const check = (iso, minutes, extra = {}) =>
      appointments.hasOverlap({ organizationId: orgId, practitionerMembershipId: dentist, ...at(iso, minutes), ...extra });
    assert.equal(await check('2026-11-22T13:30:00Z', 31), true);
    assert.equal(await check('2026-11-22T13:30:00Z', 30), false, 'termina justo al empezar la otra');
    assert.equal(await check('2026-11-22T15:30:00Z', 30), false, 'empieza justo al terminar la otra');
    assert.equal(await check('2026-11-22T14:10:00Z', 5), true, 'contenida');
    assert.equal(await appointments.hasOverlap({ organizationId: randomUUID(), practitionerMembershipId: dentist, ...at('2026-11-22T14:10:00Z', 5) }), false);
    const [first] = await dentistry.Appointment.where({ organizationId: orgId, practitionerMembershipId: dentist })
      .orderBy((row) => row.scheduledStartAt.asc()).take(1).all();
    assert.equal(await check('2026-11-22T14:10:00Z', 5, { excludeAppointmentId: first.id }), false);
    await dentistry.Appointment.where({ id: first.id }).update({
      status: 'CANCELED', canceledAt: new Date(), canceledByMembershipId: actor, cancellationReason: 'Prueba',
    });
    assert.equal(await check('2026-11-22T14:10:00Z', 5), false, 'las canceladas no ocupan la agenda');

    // Reactivar la cancelada choca con una cita creada después en su horario.
    await schedule(at('2026-11-22T14:00:00Z', 30));
    const canceled = await appointments.findById(first.id, orgId);
    canceled.schedule();
    await assert.rejects(appointments.update(canceled, orgId), (error) => {
      assert.equal(error.getResponse().code, 'APPOINTMENT_PRACTITIONER_OVERLAP');
      return true;
    });
    assert.equal((await appointments.findById(first.id, orgId)).status, 'CANCELED');
  });

  await t.test('findByFilters filtra en SQL y añade solo los contactos presentes', async () => {
    await schedule({ ...at('2026-11-23T04:30:00Z'), branchId: lima.id, patientId: other.id }); // 23:30 del 22 en Lima
    await schedule({ ...at('2026-11-23T05:00:00Z'), branchId: lima.id, patientId: other.id }); // 00:00 del 23 en Lima
    await schedule({ ...at('2026-11-22T03:59:00Z', 1) }); // 23:59 del 21 en La Paz

    const list = (filters) =>
      appointments.findByFilters({ organizationId: orgId, authorizedBranchIds: [laPaz.id, lima.id], ...filters });
    const day = await list({ civilDate: '2026-11-22' });
    const starts = day.map((a) => a.scheduledStartAt.toISOString());
    assert.ok(starts.includes('2026-11-23T04:30:00.000Z'), 'el día de Lima llega más tarde en UTC');
    assert.ok(!starts.includes('2026-11-23T05:00:00.000Z'));
    assert.ok(!starts.includes('2026-11-22T03:59:00.000Z'));
    assert.deepEqual(starts, [...starts].sort(), 'orden por inicio');
    const ofOwner = day.find((a) => a.patientId === owner.id);
    assert.equal(ofOwner.patientName, 'Luis Rojas');
    assert.equal(ofOwner.patientPhone, '71234567');

    assert.ok((await list({ civilDate: '2026-11-22', branchId: lima.id })).every((a) => a.branchId === lima.id));
    assert.deepEqual(
      await appointments.findByFilters({ organizationId: orgId, authorizedBranchIds: [laPaz.id], branchId: lima.id }),
      [],
      'una sucursal no autorizada no devuelve nada',
    );
    assert.ok((await list({ patientId: other.id })).every((a) => a.patientId === other.id));
    assert.ok((await list({ practitionerMembershipId: otherDentist })).length === 1);
    assert.ok((await list({ status: 'CANCELED' })).every((a) => a.status === 'CANCELED'));
    assert.deepEqual(await list({ status: 'NOPE' }), []);
    const range = await list({ startDate: new Date('2026-11-22T14:00:00Z'), endDate: new Date('2026-11-22T15:00:00Z') });
    assert.ok(range.length > 0);
    assert.ok(range.every((a) => a.scheduledStartAt >= new Date('2026-11-22T14:00:00Z') && a.scheduledStartAt <= new Date('2026-11-22T15:00:00Z')));
  });

  await t.test(`sin rango la agenda se limita a ${MAX_APPOINTMENT_ROWS} citas`, async () => {
    const many = await dentistry.Patient.create({
      organizationId: orgId, firstName: 'Muchas', lastName: 'Citas', createdByMembershipId: actor,
    });
    const base = new Date('2027-01-01T12:00:00Z').getTime();
    for (let i = 0; i <= MAX_APPOINTMENT_ROWS; i++) {
      await dentistry.Appointment.create({
        organizationId: orgId, branchId: laPaz.id, patientId: many.id, createdByMembershipId: actor,
        scheduledStartAt: new Date(base + i * 3_600_000), scheduledEndAt: new Date(base + i * 3_600_000 + 1_800_000),
      });
    }
    const rows = await appointments.findByFilters({ organizationId: orgId, authorizedBranchIds: [laPaz.id], patientId: many.id });
    assert.equal(rows.length, MAX_APPOINTMENT_ROWS);
    assert.equal(rows[0].scheduledStartAt.getTime(), base);
  });

  await t.test('GET /persons: búsqueda por palabras y tope en SQL', async () => {
    const persons = new PrismaPersonRepository(db);
    const add = (firstName, lastName, phone, extra = {}) =>
      dentistry.Person.create({ organizationId: orgId, firstName, lastName, phone, createdByMembershipId: actor, ...extra });
    await add('Carlos', 'Mendoza', '76543210');
    await add('Carla', 'Mendieta', '70000001');
    await add('100%', 'Real_', null);
    await add('Convertida', 'Mendoza', null, { convertedToPatientId: owner.id, convertedAt: new Date() });
    await add('Borrada', 'Mendoza', null, { deletedAt: new Date() });
    for (let i = 0; i < 60; i++) await add(`Masivo${i}`, 'Lote', null);

    const names = async (filter) =>
      (await persons.list({ organizationId: orgId, ...filter })).map((p) => `${p.firstName} ${p.lastName}`);
    assert.deepEqual(await names({ search: 'carlos mendoza' }), ['Carlos Mendoza']);
    assert.deepEqual((await names({ search: 'mend' })).sort(), ['Carla Mendieta', 'Carlos Mendoza', 'Convertida Mendoza']);
    assert.deepEqual((await names({ search: 'mend', onlyUnconverted: true })).sort(), ['Carla Mendieta', 'Carlos Mendoza']);
    assert.deepEqual(await names({ search: '6543' }), ['Carlos Mendoza']);
    assert.deepEqual(await names({ search: '%' }), ['100% Real_'], 'los comodines se buscan literalmente');
    assert.deepEqual(await names({ search: 'l_' }), ['100% Real_']);
    assert.equal((await names({})).length, 50, 'tope por defecto');
    assert.equal((await names({ limit: 500 })).length, 64, 'el máximo es 100; aquí hay 64 vigentes');
    assert.equal((await names({ limit: 2 })).length, 2);
    assert.equal((await names({}))[0], 'Masivo59 Lote', 'las más recientes primero');
  });
});
