import nodeTest from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import postgres from '@prisma/orm-postgres/runtime';
import { isolatedPostgres } from '../../../packages/db/tests/support/isolated-postgres.mjs';
import contract from '@app/db/src/prisma/generated/contract.json' with { type: 'json' };

process.env.DATABASE_URL = 'postgresql://isolated:isolated@127.0.0.1:1/never_connect';
const { PrismaClinicalEncounterRepository } = await import(
  '../dist/modules/clinical-encounter/infrastructure/prisma-clinical-encounter.repository.js'
);

nodeTest('odontograma: una evolución al cierre, superficies opcionales y fecha de la sucursal', async (t) => {
  const isolated = await isolatedPostgres(contract, createRequire(import.meta.url)('pg').types);
  t.after(() => isolated.close());
  const db = postgres({
    contractJson: contract, binding: { kind: 'pgClient', client: isolated.client }, verifyMarker: false,
  });
  const { core, dentistry } = db.orm;
  const { id: organizationId } = await core.Organization.create({ name: 'Clínica', country: 'BO', timezone: 'America/La_Paz' });
  const { id: branchId } = await core.Branch.create({ organizationId, name: 'Sede', country: 'BO', timezone: 'America/La_Paz' });
  const { id: userId } = await core.User.create({ firstName: 'Ana', lastName: 'Prueba', email: 'ana@example.test' });
  const { id: actor } = await core.OrganizationMembership.create({ organizationId, userId, status: 'ACTIVE' });
  const { id: patientId } = await dentistry.Patient.create({ organizationId, firstName: 'Luis', lastName: 'Pérez', createdByMembershipId: actor });
  const scope = { organizationId, patientId };
  const modules = ['odontogram'];
  const repository = new PrismaClinicalEncounterRepository(db, { read: async () => ({ modules }) });
  const data = {
    ...scope, branchId, startedAt: new Date('2026-12-23T02:00:00Z'),
    practitionerMembershipId: actor, createdByMembershipId: actor,
  };
  const action = { targetType: 'TOOTH', toothNumber: '16', description: 'Resina', intervention: 'RESTORATION' };
  const revisions = () => dentistry.OdontogramRevision.where(scope).orderBy((row) => row.revisionNumber.asc()).all();
  await repository.createCompletedWithProcedures(data, [action], null, userId);
  const open = await repository.create(data);
  const rows = await repository.addProcedures(scope, open.id, open.rowVersion, [
    { ...action, surfaces: ['M', 'O'], finding: 'CARIES' },
    { ...action, toothNumber: '17', surfaces: ['D'] },
  ], actor);
  assert.deepEqual(await revisions(), []);
  const close = () => repository.transition(scope, open.id, open.rowVersion + 1, {
    status: 'COMPLETED', endedAt: data.startedAt, completedAt: new Date(),
    completedByMembershipId: actor, updatedByMembershipId: actor,
  }, null, userId);
  await close();
  assert.equal(await close(), null);
  const [first] = await revisions();
  assert.equal(first.clinicalDate.toISOString().slice(0, 10), '2026-12-22');
  assert.equal(first.clinicalEncounterId, open.id);
  assert.deepEqual(first.procedureIds.sort(), rows.map((row) => row.id).sort());
  assert.deepEqual(first.state['16/O'], { finding: 'CARIES', intervention: 'RESTORATION' });
  assert.equal(first.state['16/M'].finding, 'CARIES');
  await repository.createCompletedWithProcedures(data, [{ ...action, surfaces: ['V'] }], null, userId);
  await repository.createCompletedWithProcedures({ ...data, startedAt: new Date('2026-01-01') }, [{ ...action, surfaces: ['P'] }], null, userId);
  const history = await revisions();
  assert.equal(history.length, 2);
  assert.equal(history[1].state['16/V'].intervention, 'RESTORATION');
  assert.equal(history[1].state['17/D'].intervention, 'RESTORATION');
  assert.equal(history[0].state['16/V'], undefined);
  const marked = [{ ...action, surfaces: ['P'] }];
  await repository.createCompletedWithProcedures(data, marked);
  modules.pop();
  await repository.createCompletedWithProcedures(data, marked, null, userId);
  assert.equal((await revisions()).length, 2, 'el permiso y el módulo son necesarios');
  modules.push('odontogram');
  const count = async () => (await dentistry.ClinicalEncounter.where(scope).all()).length;
  const before = await count();
  // La FK del usuario de auditoría falla al final de la transacción.
  await assert.rejects(repository.createCompletedWithProcedures(data, marked, null, actor));
  assert.equal(await count(), before);
  assert.equal((await revisions()).length, 2);
});
