// HAG-105: citas, personas y profesionales exigen el módulo `appointments` del plan;
// convertir una persona en paciente exige además `patients` (HAG-115: se acumulan).
import test from 'node:test';
import assert from 'node:assert/strict';
import { ForbiddenException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants.js';
import { Reflector } from '@nestjs/core';
import { parsePlanEntitlements } from '../dist/modules/auth/application/contracts/plan-entitlements.js';
import { DentistryModuleGuard } from '../dist/modules/auth/presentation/http/guards/dentistry-module.guard.js';
import { REQUIRED_MODULE } from '../dist/modules/auth/presentation/http/decorators/require-module.decorator.js';
import { AppointmentController } from '../dist/modules/appointment/presentation/http/appointment.controller.js';
import { PersonController } from '../dist/modules/person/presentation/http/person.controller.js';
import { PractitionerController } from '../dist/modules/practitioner/presentation/http/practitioner.controller.js';
import { BranchController } from '../dist/modules/branch/presentation/http/branch.controller.js';

const organizationId = '00000000-0000-0000-0000-000000000105';

const plan = (features) =>
  parsePlanEntitlements({
    schemaVersion: 1,
    limits: { patients: 300, members: 2, branches: 1 },
    features: { clinicalHistory: false, appointments: false, procedureNotes: false, ...features },
  });

function contextFor(controller, method) {
  return {
    getHandler: () => controller.prototype[method],
    getClass: () => controller,
    switchToHttp: () => ({ getRequest: () => ({ user: { organizationId } }) }),
  };
}

const guardWith = (entitlements) =>
  new DentistryModuleGuard(new Reflector(), { read: async () => entitlements });

async function assertBlocked(promise, module) {
  await assert.rejects(promise, (error) => {
    assert.ok(error instanceof ForbiddenException);
    assert.equal(error.getResponse().code, 'MODULE_NOT_IN_PLAN');
    assert.equal(error.getResponse().module, module);
    return true;
  });
}

const gated = [
  [AppointmentController, ['create', 'list', 'getById', 'updateStatus', 'cancel']],
  [PersonController, ['create', 'list', 'getById']],
  [PractitionerController, ['list']],
];

test('los tres controladores registran el guard de módulo y exigen appointments', () => {
  for (const [controller] of gated) {
    const guards = Reflect.getMetadata(GUARDS_METADATA, controller) ?? [];
    assert.ok(guards.includes(DentistryModuleGuard), `${controller.name} sin DentistryModuleGuard`);
    assert.equal(Reflect.getMetadata(REQUIRED_MODULE, controller), 'appointments');
  }
  assert.equal(Reflect.getMetadata(REQUIRED_MODULE, PersonController.prototype.convert), 'patients');
});

test('Mi clínica (GET /branches) no depende del plan', () => {
  assert.equal(Reflect.getMetadata(REQUIRED_MODULE, BranchController), undefined);
});

test('sin appointments en el plan, cada ruta responde MODULE_NOT_IN_PLAN; con él, pasa', async () => {
  const withoutAgenda = guardWith(plan({ clinicalHistory: true }));
  const withAgenda = guardWith(plan({ appointments: true }));
  for (const [controller, methods] of gated) {
    for (const method of methods) {
      assert.equal(typeof controller.prototype[method], 'function', `${controller.name}.${method}`);
      await assertBlocked(withoutAgenda.canActivate(contextFor(controller, method)), 'appointments');
      assert.equal(await withAgenda.canActivate(contextFor(controller, method)), true);
    }
  }
});

test('sin plan vigente las rutas de agenda se rechazan', async () => {
  await assert.rejects(
    guardWith(null).canActivate(contextFor(AppointmentController, 'list')),
    ForbiddenException,
  );
});

test('convertir una persona exige patients aunque la agenda esté incluida', async () => {
  await assertBlocked(
    guardWith(plan({ appointments: true })).canActivate(contextFor(PersonController, 'convert')),
    'patients',
  );
  assert.equal(
    await guardWith(plan({ appointments: true, clinicalHistory: true })).canActivate(
      contextFor(PersonController, 'convert'),
    ),
    true,
  );
});

// HAG-115: el @RequireModule del método se suma al de la clase, no lo reemplaza.
test('convertir una persona exige también la agenda: sin appointments responde 403', async () => {
  await assertBlocked(
    guardWith(plan({ clinicalHistory: true })).canActivate(contextFor(PersonController, 'convert')),
    'appointments',
  );
  // Sin ninguno de los dos, el 403 nombra primero el módulo del controlador.
  await assertBlocked(
    guardWith(plan({})).canActivate(contextFor(PersonController, 'convert')),
    'appointments',
  );
});

test('los módulos de clase y de método se acumulan en los demás controladores', async () => {
  const { ClinicalEncounterController } = await import(
    '../dist/modules/clinical-encounter/presentation/http/clinical-encounter.controller.js'
  );
  const quick = Object.getOwnPropertyNames(ClinicalEncounterController.prototype).find(
    (name) => Reflect.getMetadata(REQUIRED_MODULE, ClinicalEncounterController.prototype[name]) === 'procedures',
  );
  assert.ok(quick, 'falta el método con @RequireModule(procedures)');
  await assertBlocked(
    guardWith(plan({ procedureNotes: true })).canActivate(contextFor(ClinicalEncounterController, quick)),
    'patients',
  );
  assert.equal(
    await guardWith(plan({ procedureNotes: true, clinicalHistory: true })).canActivate(
      contextFor(ClinicalEncounterController, quick),
    ),
    true,
  );
});
