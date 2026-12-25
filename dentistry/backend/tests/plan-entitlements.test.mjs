import test from 'node:test';
import assert from 'node:assert/strict';
import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  EXPLICIT_ONLY_MODULES,
  isModuleEnabled,
  MODULE_FEATURES,
  parsePlanEntitlements,
} from '../dist/modules/auth/application/contracts/plan-entitlements.js';
import { PrismaPlanEntitlementsReader } from '../dist/modules/auth/infrastructure/prisma-plan-entitlements.reader.js';
import { DentistryModuleGuard } from '../dist/modules/auth/presentation/http/guards/dentistry-module.guard.js';
import { REQUIRED_MODULE } from '../dist/modules/auth/presentation/http/decorators/require-module.decorator.js';

const organizationId = '00000000-0000-0000-0000-000000000001';
const now = new Date('2026-11-13T12:00:00.000Z');
// Plan base del diccionario (packages/db target-schema-dictionary §7.1).
const BASIC = {
  schemaVersion: 1,
  limits: { patients: 300, branches: 1, members: 2 },
  features: {
    clinicalHistory: true, appointments: true, procedureNotes: true,
    customForms: false, payments: false, treatments: false,
    odontogram: false, files: false, patientSelfService: false,
  },
};

test('deriva los módulos de las funciones del plan y lee sus límites', () => {
  const result = parsePlanEntitlements(BASIC);
  assert.deepEqual(result.modules, ['patients', 'agenda', 'appointments', 'procedures']);
  assert.deepEqual(result.limits, {
    patients: 300, members: 2, branches: 1, fileStorageBytes: null, filesPerPatient: null,
  });
  assert.equal(isModuleEnabled(result, 'agenda'), true);
  assert.equal(isModuleEnabled(result, 'payments'), false);
  assert.equal(isModuleEnabled(result, 'inventory'), false);
});

test('solo una función en true habilita su módulo', () => {
  const result = parsePlanEntitlements({
    features: { inventory: true, dashboard: 'true', services: 1, payments: false },
  });
  assert.deepEqual(result.modules, ['inventory']);
});

test('la función files habilita archivos y sus cupos se leen del plan', () => {
  const result = parsePlanEntitlements({
    ...BASIC,
    limits: { ...BASIC.limits, fileStorageBytes: 2147483648, filesPerPatient: 50 },
    features: { ...BASIC.features, files: true },
  });
  assert.equal(isModuleEnabled(result, 'files'), true);
  assert.equal(result.limits.fileStorageBytes, 2147483648);
  assert.equal(result.limits.filesPerPatient, 50);
  assert.equal(isModuleEnabled(parsePlanEntitlements(BASIC), 'files'), false);
});

test('un snapshot antiguo sin funciones no restringe y sin límites no aplica cupo', () => {
  const result = parsePlanEntitlements({ schemaVersion: 1, limits: { patients: 0, users: 2 } });
  assert.equal(result.modules, null);
  assert.equal(isModuleEnabled(result, 'payments'), true);
  assert.deepEqual(result.limits, {
    patients: null, members: null, branches: null, fileStorageBytes: null, filesPerPatient: null,
  });
  assert.deepEqual(parsePlanEntitlements(null).limits.patients, null);
});

test('HAG-155: la función voiceCommands habilita el módulo commands', () => {
  assert.equal(MODULE_FEATURES.commands, 'voiceCommands');
  assert.equal(isModuleEnabled(parsePlanEntitlements(BASIC), 'commands'), false);
  const premium = parsePlanEntitlements({ ...BASIC, features: { ...BASIC.features, voiceCommands: true } });
  assert.deepEqual(premium.modules, ['patients', 'agenda', 'appointments', 'procedures', 'commands']);
  assert.equal(isModuleEnabled(premium, 'commands'), true);
  assert.equal(
    isModuleEnabled(parsePlanEntitlements({ features: { voiceCommands: 'true' } }), 'commands'),
    false,
    'solo true habilita',
  );
});

test('HAG-155: un snapshot antiguo (modules null) no habilita los módulos de pago', () => {
  const legacy = parsePlanEntitlements({ schemaVersion: 1 });
  assert.equal(legacy.modules, null);
  assert.deepEqual([...EXPLICIT_ONLY_MODULES], ['odontogram', 'commands', 'googleCalendar', 'teamManagement']);
  assert.equal(isModuleEnabled(legacy, 'commands'), false);
  assert.equal(isModuleEnabled(legacy, 'googleCalendar'), false);
  assert.equal(isModuleEnabled(legacy, 'teamManagement'), false);
  assert.equal(isModuleEnabled(legacy, 'odontogram'), false);
  assert.equal(isModuleEnabled(parsePlanEntitlements({ features: { odontogram: true } }), 'odontogram'), true);
  for (const teamManagement of [true, false, undefined, 'true']) {
    const plan = parsePlanEntitlements({ features: { teamManagement } });
    assert.equal(isModuleEnabled(plan, 'teamManagement'), teamManagement === true);
  }
  assert.equal(isModuleEnabled(legacy, 'patients'), true, 'los demás siguen habilitados');
});

function readerWith(assignments) {
  const prisma = { orm: { core: { OrganizationPlanAssignment: {
    where: (filter) => ({
      all: async () => assignments.filter((row) =>
        row.organizationId === filter.organizationId && row.vertical === filter.vertical),
    }),
  } } } };
  return new PrismaPlanEntitlementsReader(prisma);
}

const assignment = (overrides = {}) => ({
  organizationId, vertical: 'DENTISTRY', status: 'ACTIVE',
  startsAt: new Date('2026-11-01T00:00:00.000Z'), endsAt: new Date('2026-12-01T00:00:00.000Z'),
  entitlementsSnapshot: BASIC, ...overrides,
});

test('el lector solo usa la asignación vigente de Dentistry', async () => {
  assert.equal(await readerWith([]).read(organizationId, now), null);
  assert.equal(await readerWith([assignment({ status: 'SUSPENDED' })]).read(organizationId, now), null);
  assert.equal(await readerWith([assignment({ endsAt: now })]).read(organizationId, now), null);
  const current = await readerWith([
    assignment({ status: 'CANCELED', entitlementsSnapshot: { schemaVersion: 1 } }),
    assignment({ status: 'TRIALING' }),
  ]).read(organizationId, now);
  assert.equal(current.limits.patients, 300);
});

function contextFor(module) {
  const handler = () => undefined;
  if (module) Reflect.defineMetadata(REQUIRED_MODULE, module, handler);
  return {
    getHandler: () => handler,
    getClass: () => class {},
    switchToHttp: () => ({ getRequest: () => ({ user: { organizationId } }) }),
  };
}

function guardWith(entitlements) {
  let reads = 0;
  const guard = new DentistryModuleGuard(new Reflector(), {
    read: async () => { reads += 1; return entitlements; },
  });
  return { guard, reads: () => reads };
}

test('el guard deja pasar rutas sin módulo requerido sin consultar el plan', async () => {
  const { guard, reads } = guardWith(null);
  assert.equal(await guard.canActivate(contextFor(undefined)), true);
  assert.equal(reads(), 0);
});

test('el guard permite módulos incluidos y rechaza los demás', async () => {
  const { guard } = guardWith(parsePlanEntitlements(BASIC));
  assert.equal(await guard.canActivate(contextFor('agenda')), true);
  await assert.rejects(guard.canActivate(contextFor('inventory')), (error) => {
    assert.ok(error instanceof ForbiddenException);
    assert.equal(error.getResponse().code, 'MODULE_NOT_IN_PLAN');
    assert.equal(error.getResponse().module, 'inventory');
    return true;
  });
});

test('HAG-155: el guard rechaza commands con un snapshot antiguo', async () => {
  const { guard } = guardWith(parsePlanEntitlements({ schemaVersion: 1 }));
  assert.equal(await guard.canActivate(contextFor('agenda')), true);
  await assert.rejects(guard.canActivate(contextFor('commands')), (error) => {
    assert.equal(error.getResponse().code, 'MODULE_NOT_IN_PLAN');
    assert.equal(error.getResponse().module, 'commands');
    return true;
  });
});

test('el guard rechaza cuando no hay plan vigente', async () => {
  const { guard } = guardWith(null);
  await assert.rejects(guard.canActivate(contextFor('agenda')), ForbiddenException);
});
