import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import postgres from '@prisma/orm-postgres/runtime';
import { isolatedPostgres } from '../../../packages/db/tests/support/isolated-postgres.mjs';
import contract from '@app/db/src/prisma/generated/contract.json' with { type: 'json' };

process.env.DATABASE_URL =
  'postgresql://isolated:isolated@127.0.0.1:1/never_connect';
const { DentalServiceRepository } = await import(
  '../dist/modules/dental-service/dental-service.repository.js'
);

async function setup(t) {
  const isolated = await isolatedPostgres(
    contract,
    createRequire(import.meta.url)('pg').types,
  );
  t.after(() => isolated.close());
  const db = postgres({
    contractJson: contract,
    binding: { kind: 'pgClient', client: isolated.client },
    verifyMarker: false,
  });
  const actor = {
    organizationId: (
      await db.orm.core.Organization.create({
        name: 'Clínica Test',
        country: 'BO',
        timezone: 'America/La_Paz',
      })
    ).id,
    membershipId: randomUUID(),
    permissions: [],
  };
  return { db, actor, catalog: new DentalServiceRepository(db) };
}
const { QuotationService } = await import(
  '../dist/modules/quotation/quotation.service.js'
);
const { DraftDto } = await import('../dist/modules/quotation/quotation.dto.js');
const { plainToInstance } = await import('class-transformer');
const { validate } = await import('class-validator');

test('valida cantidad, precios, líneas repetidas y fechas de cotización', async () => {
  const item = {
    serviceId: randomUUID(),
    quantity: 1,
    unitPriceMinor: 0,
    basePriceMinor: 0,
  };
  const errors = (items) =>
    validate(
      plainToInstance(DraftDto, { title: 'Consulta', currency: 'BOB', items }),
    );
  assert.equal((await errors([item])).length, 0);
  for (const items of [
    [],
    [null],
    [item, item],
    [{ ...item, quantity: 0 }],
    [{ ...item, unitPriceMinor: -1 }],
    [{ ...item, quantity: 1.5 }],
  ]) {
    assert.ok((await errors(items)).length);
  }
});

test('cotizaciones por clínica, importes históricos, emisión y control de versiones', async (t) => {
  const { db, actor, catalog } = await setup(t);
  const service = new QuotationService(db, {
    read: async () => ({ modules: ['patients'] }),
  });
  actor.permissions.push('dentistry:services:read', 'dentistry:patients:read');
  const org = actor.organizationId;
  const { id: patientId } = await db.orm.dentistry.Patient.create({
    organizationId: org,
    firstName: 'Ana',
    lastName: 'Paz',
    createdByMembershipId: actor.membershipId,
  });
  const first = await catalog.save(actor, {
    name: 'Resina',
    basePriceMinor: 10000,
  });
  const second = await catalog.save(actor, {
    name: 'Limpieza',
    basePriceMinor: 15000,
  });
  const line = {
    serviceId: first.id,
    quantity: 3,
    basePriceMinor: 10000,
    unitPriceMinor: 10000,
  };
  const draft = { title: 'Restauración', currency: 'BOB', items: [line] };
  await assert.rejects(
    service.save(actor, { ...draft, patientId: randomUUID() }),
    { status: 404 },
  );
  await assert.rejects(
    service.save(actor, { ...draft, validUntilDate: '2026-02-31' }),
    { status: 400 },
  );
  await assert.rejects(service.save(actor, { ...draft, currency: 'USD' }), {
    status: 409,
  });
  const discounted = { ...line, unitPriceMinor: 9500 };
  await assert.rejects(service.save(actor, { ...draft, items: [discounted] }), {
    status: 403,
  });
  actor.permissions.push('dentistry:quotations:override-price');
  await assert.rejects(
    service.save(actor, {
      ...draft,
      items: [{ ...line, unitPriceMinor: 2147483647 }],
    }),
    { status: 400 },
  );
  const { id, rowVersion } = await service.save(actor, draft);
  await assert.rejects(service.document(org, id), { status: 409 });
  const other = { ...actor, organizationId: randomUUID() };
  await assert.rejects(service.get(other.organizationId, id), { status: 404 });
  await assert.rejects(service.save(other, draft), { status: 409 });
  const edit = { id, rowVersion };
  const items = [
    discounted,
    {
      serviceId: second.id,
      quantity: 1,
      basePriceMinor: 15000,
      unitPriceMinor: 15000,
    },
  ];
  const updated = await service.save(
    actor,
    { ...draft, items, patientId, validUntilDate: '2027-01-12' },
    edit,
  );
  assert.equal(updated.totalMinor, 43500);
  await assert.rejects(service.save(actor, draft, edit), { status: 409 });
  await assert.rejects(service.transition(actor, id, rowVersion, 'ISSUED'), {
    status: 409,
  });
  const issued = await service.transition(
    actor,
    id,
    updated.rowVersion,
    'ISSUED',
  );
  assert.equal(issued.number, 1);
  await db.orm.core.Organization.where({ id: org }).update({ name: 'Cambio' });
  const document = await service.document(org, id);
  assert.equal(document.issuerName, 'Clínica Test');
  const { renderQuotation } = await import(
    '../dist/modules/quotation/quotation-pdf.js'
  );
  const { buffer } = await import('node:stream/consumers');
  const pdf = await buffer(
    renderQuotation({
      ...document,
      items: Array.from({ length: 100 }, () => document.items[0]),
    }),
  );
  const contents = pdf.toString('latin1');
  assert.match(contents, /^%PDF-/);
  assert.ok(contents.match(/\/Type \/Page\b/g).length > 1);
  assert.match(contents, /%%EOF\s*$/);
  await assert.rejects(
    service.transition(actor, id, issued.rowVersion, 'ISSUED'),
    { status: 409 },
  );
  await assert.rejects(
    service.save(actor, draft, { id, rowVersion: issued.rowVersion }),
    { status: 409 },
  );
  await catalog.save(
    actor,
    { name: 'Nueva resina', basePriceMinor: 12000, isActive: false },
    first.id,
  );
  await assert.rejects(service.save(actor, draft), { status: 409 });
  const saved = await service.get(org, id);
  assert.equal(saved.patientName, 'Ana Paz');
  assert.deepEqual(
    saved.items.map((i) => [i.serviceName, i.unitPriceMinor]),
    [
      ['Resina', 9500],
      ['Limpieza', 15000],
    ],
  );
  assert.equal((await service.list(org)).length, 1);
  assert.equal((await service.list(other.organizationId)).length, 0);
  await service.transition(actor, id, issued.rowVersion, 'REJECTED');
  await assert.rejects(
    service.transition(actor, id, issued.rowVersion + 1, 'CANCELED'),
    { status: 409 },
  );
});

test('convertir asigna una sola vez, conserva la oferta y los abonos reducen el saldo', async (t) => {
  const { db, actor, catalog } = await setup(t);
  const quotes = new QuotationService(db, {
    read: async () => ({ modules: ['patients', 'treatments', 'services'] }),
  });
  const org = actor.organizationId;
  const { id: patientId } = await db.orm.dentistry.Patient.create({
    organizationId: org,
    firstName: 'Luz',
    lastName: 'Díaz',
    createdByMembershipId: actor.membershipId,
  });
  actor.permissions.push(
    'dentistry:services:read',
    'dentistry:quotations:read',
    'dentistry:patients:read',
  );
  const { id: serviceId } = await catalog.save(actor, {
    name: 'Resina',
    basePriceMinor: 12500,
  });
  const draft = await quotes.save(actor, {
    title: 'Tratamiento',
    currency: 'BOB',
    items: [
      { serviceId, quantity: 3, basePriceMinor: 12500, unitPriceMinor: 12500 },
    ],
  });
  const dto = {
    title: 'Restauraciones',
    patientId,
    estimatedSessions: 2,
    rowVersion: draft.rowVersion,
  };
  await assert.rejects(quotes.convert(actor, draft.id, dto), { status: 403 });
  actor.permissions.push('dentistry:treatments:create');
  await assert.rejects(quotes.convert(actor, draft.id, dto), { status: 409 });
  const issued = await quotes.transition(
    actor,
    draft.id,
    draft.rowVersion,
    'ISSUED',
  );
  await assert.rejects(quotes.convert(actor, draft.id, dto), { status: 409 });
  dto.rowVersion = issued.rowVersion;
  await assert.rejects(
    quotes.convert(actor, draft.id, { ...dto, patientId: randomUUID() }),
    { status: 404 },
  );
  await catalog.save(
    actor,
    { basePriceMinor: 24000, isActive: false },
    serviceId,
  );
  const result = await quotes.convert(actor, draft.id, dto);
  assert.deepEqual(await quotes.convert(actor, draft.id, dto), result);
  const converted = await quotes.get(org, draft.id);
  assert.equal(converted.status, 'CONVERTED');
  assert.equal(converted.patientId, patientId);
  assert.equal((await quotes.list(org))[0].status, 'CONVERTED');
  assert.equal((await quotes.document(org, draft.id)).patientName, null);
  await assert.rejects(
    quotes.convert(actor, draft.id, { ...dto, patientId: randomUUID() }),
    { status: 409 },
  );
  await assert.rejects(
    quotes.transition(actor, draft.id, converted.rowVersion, 'CANCELED'),
    { status: 409 },
  );
  const { PrismaTreatmentRepository } = await import(
    '../dist/modules/treatment/infrastructure/prisma-treatment.repository.js'
  );
  const treatments = new PrismaTreatmentRepository(db);
  const scope = { organizationId: org, patientId };
  const treatment = await treatments.findById(scope, result.id);
  assert.equal(treatment.quotationId, draft.id);
  assert.equal(treatment.status, 'ACCEPTED');
  assert.equal(treatment.estimatedSessions, 2);
  assert.equal(treatment.balanceMinor, 37500);
  assert.equal(treatment.paidMinor, 0);
  await db.orm.dentistry.Payment.create({
    ...scope,
    treatmentId: result.id,
    branchId: randomUUID(),
    amountMinor: 10000,
    currency: 'BOB',
    paymentMethod: 'CASH',
    paidAt: new Date(),
    receivedByMembershipId: actor.membershipId,
  });
  const page = await treatments.findPage(scope);
  assert.equal(page.items.length, 1);
  assert.equal(page.items[0].balanceMinor, 27500);
});

async function setupPlan(t) {
  const { db, actor, catalog } = await setup(t);
  const { PrismaTreatmentRepository } = await import(
    '../dist/modules/treatment/infrastructure/prisma-treatment.repository.js'
  );
  const { TreatmentPlanUseCase } = await import(
    '../dist/modules/treatment/application/use-case/treatment-plan.use-case.js'
  );
  const { organizationId, membershipId } = actor;
  actor.permissions.push(
    'dentistry:services:read',
    'dentistry:quotations:read',
    'dentistry:patients:read',
    'dentistry:treatments:create',
  );
  const modules = ['patients', 'treatments', 'services', 'odontogram'];
  const plans = { read: async () => ({ modules }) };
  const quotes = new QuotationService(db, plans);
  const { id: patientId } = await db.orm.dentistry.Patient.create({
    organizationId,
    firstName: 'Eva',
    lastName: 'Reyes',
    createdByMembershipId: membershipId,
  });
  const { id: serviceId } = await catalog.save(actor, {
    name: 'Resina',
    basePriceMinor: 12500,
  });
  const draft = await quotes.save(actor, {
    title: 'Restauraciones',
    currency: 'BOB',
    items: [
      { serviceId, quantity: 1, basePriceMinor: 12500, unitPriceMinor: 12500 },
    ],
  });
  const issued = await quotes.transition(
    actor,
    draft.id,
    draft.rowVersion,
    'ISSUED',
  );
  const { id } = await quotes.convert(actor, draft.id, {
    title: 'Restauraciones',
    patientId,
    rowVersion: issued.rowVersion,
  });
  const scope = { organizationId, patientId };
  const repository = new PrismaTreatmentRepository(db);
  const plan = new TreatmentPlanUseCase(
    { assertPatient: async () => {} },
    repository,
  );
  const { items } = await quotes.get(organizationId, draft.id);
  const step = {
    id: randomUUID(),
    quotationItemId: items[0].id,
    targetType: 'TOOTH',
    toothNumber: '16',
    description: 'Resina',
  };
  return {
    db,
    scope,
    plan,
    plans,
    repository,
    step,
    id,
    membershipId,
    serviceId,
  };
}

test('plan clínico por servicio, reintentos, paciente, pieza, cancelación y cierre', async (t) => {
  const { db, scope, plan, repository, step, id, membershipId } =
    await setupPlan(t);
  const add = (input) => plan.add(scope, id, membershipId, input);
  assert.deepEqual(await plan.list(scope, id), []);
  await assert.rejects(plan.list({ ...scope, patientId: randomUUID() }, id), {
    status: 404,
  });
  await assert.rejects(
    plan.list({ ...scope, organizationId: randomUUID() }, id),
    { status: 404 },
  );
  await assert.rejects(add({ ...step, quotationItemId: randomUUID() }), {
    status: 404,
  });
  await assert.rejects(add({ ...step, toothNumber: '49' }), { status: 400 });
  await assert.rejects(
    add({ ...step, targetType: 'REGION', toothNumber: undefined }),
    { status: 400 },
  );
  const first = await add(step);
  assert.equal(first[0].status, 'PLANNED');
  assert.deepEqual(await add(step), first);
  await assert.rejects(add({ ...step, toothNumber: '17' }), { status: 409 });
  assert.equal(
    (await add({ ...step, id: randomUUID(), toothNumber: '17' })).length,
    2,
  );
  assert.equal(
    (await plan.cancel(scope, id, membershipId, step.id))[0].status,
    'CANCELED',
  );
  assert.equal((await repository.findById(scope, id)).balanceMinor, 12500);
  await db.orm.dentistry.Treatment.where({ ...scope, id }).update({
    status: 'CANCELED',
  });
  await assert.rejects(add({ ...step, id: randomUUID() }), { status: 409 });
  assert.equal((await plan.list(scope, id)).length, 2);
});

test('un paso cotizado se reserva una sola vez, se completa con la atención y se libera al anular', async (t) => {
  const { db, scope, plan, plans, step, id, membershipId, serviceId } =
    await setupPlan(t);
  const { PrismaClinicalEncounterRepository } = await import(
    '../dist/modules/clinical-encounter/infrastructure/prisma-clinical-encounter.repository.js'
  );
  const encounters = new PrismaClinicalEncounterRepository(db, plans);
  const { organizationId } = scope;
  const { id: branchId } = await db.orm.core.Branch.create({
    organizationId,
    name: 'Sede',
    country: 'BO',
    timezone: 'America/La_Paz',
  });
  const { id: userId } = await db.orm.core.User.create({
    firstName: 'Ana',
    lastName: 'Prueba',
    email: 'ana@example.test',
  });
  await db.orm.core.OrganizationMembership.create({
    id: membershipId,
    organizationId,
    userId,
    status: 'ACTIVE',
  });
  await plan.add(scope, id, membershipId, step);
  const refs = async () =>
    (
      await encounters.getReferenceData({
        ...scope,
        authorizedBranchIds: [branchId],
        membershipId,
      })
    ).treatmentProcedures;
  assert.equal((await refs())[0].plannedTarget.serviceId, serviceId);
  const open = await encounters.create({
    ...scope,
    branchId,
    treatmentId: id,
    startedAt: new Date(),
    practitionerMembershipId: membershipId,
    createdByMembershipId: membershipId,
  });
  const state = async () => (await plan.list(scope, id))[0].status;
  const action = {
    targetType: 'TOOTH',
    toothNumber: '16',
    description: 'Resina',
    intervention: 'RESTORATION',
    surfaces: ['O'],
    serviceId,
    treatmentProcedureId: step.id,
  };
  const add = (actions, version = open.rowVersion) =>
    encounters.addProcedures(scope, open.id, version, actions, membershipId);
  await assert.rejects(add([{ ...action, toothNumber: '17' }]), {
    status: 422,
  });
  await assert.rejects(add([action, action]), { status: 422 });
  assert.equal(await state(), 'PLANNED');
  await add([action]);
  assert.equal(await state(), 'IN_PROGRESS');
  assert.deepEqual(await refs(), []);
  await assert.rejects(add([action], open.rowVersion + 1), { status: 409 });
  await assert.rejects(plan.cancel(scope, id, membershipId, step.id), {
    status: 409,
  });
  assert.equal(await db.orm.dentistry.OdontogramRevision.first(scope), null);
  const close = (user) =>
    encounters.transition(
      scope,
      open.id,
      open.rowVersion + 1,
      {
        status: 'COMPLETED',
        endedAt: new Date(),
        completedAt: new Date(),
        completedByMembershipId: membershipId,
        updatedByMembershipId: membershipId,
      },
      null,
      user,
    );
  await assert.rejects(close(randomUUID()));
  assert.equal(await state(), 'IN_PROGRESS');
  const completed = await close(userId);
  assert.equal(await state(), 'COMPLETED');
  assert.equal(
    (await db.orm.dentistry.OdontogramRevision.first(scope)).state['16/O']
      .intervention,
    'RESTORATION',
  );
  await encounters.voidUnpaid(scope, open.id, completed.rowVersion, {
    status: 'VOIDED',
    voidedAt: new Date(),
    voidReason: 'Corrección',
    voidedByMembershipId: membershipId,
    updatedByMembershipId: membershipId,
  });
  assert.equal(await state(), 'PLANNED');
  assert.equal((await refs())[0].id, step.id);
});
