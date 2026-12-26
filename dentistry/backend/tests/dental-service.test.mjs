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
    organizationId: randomUUID(),
    membershipId: randomUUID(),
    permissions: [],
  };
  return { db, actor, catalog: new DentalServiceRepository(db) };
}
test('el catálogo aísla clínicas, valida códigos y preserva los servicios desactivados', async (t) => {
  const { catalog, actor } = await setup(t);
  const data = { name: ' Resina ', code: 'R', basePriceMinor: 25000 };
  const service = await catalog.save(actor, data);
  assert.equal(service.name, 'Resina');
  assert.equal(service.currency, 'BOB');
  assert.equal(service.isActive, true);
  await assert.rejects(catalog.save(actor, data), { status: 409 });
  const other = { ...actor, organizationId: randomUUID() };
  await assert.rejects(catalog.save(other, { isActive: false }, service.id), {
    status: 404,
  });
  assert.deepEqual(await catalog.list(other.organizationId), []);
  await catalog.save(other, data);
  const edited = await catalog.save(
    actor,
    { basePriceMinor: 0, isActive: false },
    service.id,
  );
  assert.equal(edited.basePriceMinor, 0);
  assert.equal(edited.isActive, false);
  assert.equal(edited.code, 'R');
  assert.deepEqual(await catalog.list(actor.organizationId), [edited]);
});
