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
});
