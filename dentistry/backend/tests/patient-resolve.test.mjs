import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Module, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { SignJWT } from 'jose';

/**
 * GET /patients/resolve (HAG-147): reglas puras, SQL real contra PostgreSQL
 * aislado (PGlite) y cableado HTTP con guards de producción. Nunca usa
 * DATABASE_URL ni una base desplegada.
 */
const directory = mkdtempSync(join(tmpdir(), 'patient-resolve-'));
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const keyPath = join(directory, 'public.pem');
writeFileSync(keyPath, publicKey.export({ type: 'spki', format: 'pem' }));
Object.assign(process.env, {
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://isolated:isolated@127.0.0.1:1/never_connect',
  FRONTEND_URL: 'http://127.0.0.1:3000',
  JWT_PUBLIC_KEY_PATH: keyPath,
  JWT_ISSUER: 'patient-resolve-tests',
  JWT_DENTISTRY_AUDIENCE: 'dentistry-api',
});

const resolution = await import('../dist/modules/patient/application/patient-resolution.js');
const { PrismaPatientRepository } = await import(
  '../dist/modules/patient/infrastructure/prisma-patient.repository.js'
);
const { PatientModule } = await import('../dist/modules/patient/patient.module.js');
const { PatientRepository } = await import(
  '../dist/modules/patient/domain/repositories/patient.repository.js'
);
const { DentistryAuthModule } = await import('../dist/modules/auth/dentistry-auth.module.js');
const { PlanEntitlementsReader } = await import(
  '../dist/modules/auth/application/ports/plan-entitlements.reader.js'
);
const { parsePlanEntitlements } = await import(
  '../dist/modules/auth/application/contracts/plan-entitlements.js'
);

test('reglas puras de resolución', () => {
  const { nameTokens, normalizeDocumentNumber, maskTrailing, foldText } = resolution;
  assert.deepEqual(nameTokens('  Juan   PÉREZ '), ['juan', 'perez']);
  assert.deepEqual(nameTokens('María de los Ángeles Núñez'), ['maria', 'de', 'los', 'angeles']);
  assert.deepEqual(nameTokens('J. Pérez'), ['perez'], 'descarta palabras de menos de 2 caracteres');
  assert.deepEqual(nameTokens('a b'), []);
  assert.deepEqual(nameTokens(undefined), []);
  assert.equal(foldText('ÑANDÚ Çağlar'), 'nandu caglar');
  assert.equal(normalizeDocumentNumber(' 91 67.738-lp '), '9167738LP');
  assert.equal(normalizeDocumentNumber('---'), '');
  assert.equal(normalizeDocumentNumber(null), '');
  assert.equal(maskTrailing('9167738'), '****738');
  assert.equal(maskTrailing('70012345'), '*****345');
  assert.equal(maskTrailing('123'), '***');
  assert.equal(maskTrailing('  '), null);
  assert.equal(maskTrailing(null), null);
});

test('resolución contra PostgreSQL aislado', { timeout: 120_000 }, async (t) => {
  const repoRoot = new URL('../../../', import.meta.url);
  const require = createRequire(import.meta.url);
  const { types } = require('pg');
  const { default: postgres } = await import('@prisma/orm-postgres/runtime');
  const { isolatedPostgres } = await import(
    new URL('packages/db/tests/support/isolated-postgres.mjs', repoRoot).href
  );
  const contract = JSON.parse(
    readFileSync(new URL('packages/db/src/prisma/generated/contract.json', repoRoot), 'utf8'),
  );
  const isolated = await isolatedPostgres(contract, types);
  t.after(() => isolated.close());
  const db = postgres({
    contractJson: contract,
    binding: { kind: 'pgClient', client: isolated.client },
    verifyMarker: false,
  });
  const repository = new PrismaPatientRepository(db);
  const orgId = randomUUID();
  const otherOrgId = randomUUID();
  const actor = randomUUID();
  const add = (firstName, lastName, extra = {}) =>
    db.orm.dentistry.Patient.create({
      organizationId: orgId,
      firstName,
      lastName,
      createdByMembershipId: actor,
      ...extra,
    });
  await add('Juan', 'Pérez Núñez', { documentType: 'CI', documentNumber: '9.167-738 lp', phone: '70012345' });
  await add('JUAN CARLOS', 'Perez');
  await add('Juana', 'Gómez');
  await add('Ernesto', 'Quispe', { documentType: 'CI', documentNumber: '9167738' });
  await add('Ernesto', 'Borrado', { deletedAt: new Date() });
  await add('Ernesto', 'Inactivo', { status: 'INACTIVE' });
  await add('100%', 'Real_');
  await db.orm.dentistry.Patient.create({
    organizationId: otherOrgId,
    firstName: 'Juan',
    lastName: 'Pérez',
    documentType: 'CI',
    documentNumber: '9167738LP',
    createdByMembershipId: actor,
  });

  const names = async ({ name, documentNumber = null, organizationId = orgId, limit = 6 }) =>
    (
      await repository.resolveCandidates({
        organizationId,
        nameTokens: resolution.nameTokens(name),
        documentNumber,
        limit,
      })
    ).map((p) => `${p.firstName} ${p.lastName}`);

  await t.test('todas las palabras deben aparecer en nombre o apellido', async () => {
    assert.deepEqual(await names({ name: 'Juan Pérez' }), ['JUAN CARLOS Perez', 'Juan Pérez Núñez']);
    assert.deepEqual(await names({ name: 'juan carlos perez' }), ['JUAN CARLOS Perez']);
    assert.deepEqual(await names({ name: 'juan' }), ['Juana Gómez', 'JUAN CARLOS Perez', 'Juan Pérez Núñez']);
    assert.deepEqual(await names({ name: 'juan lopez' }), []);
  });

  await t.test('sin distinguir mayúsculas ni tildes, en ambos sentidos', async () => {
    assert.deepEqual(await names({ name: 'nunez' }), ['Juan Pérez Núñez']);
    assert.deepEqual(await names({ name: 'NÚÑEZ' }), ['Juan Pérez Núñez']);
    assert.deepEqual(await names({ name: 'gomez juana' }), ['Juana Gómez']);
    assert.deepEqual(await names({ name: 'pérez' }), ['JUAN CARLOS Perez', 'Juan Pérez Núñez']);
  });

  await t.test('los comodines de LIKE se buscan literalmente', async () => {
    assert.deepEqual(await names({ name: '0%' }), ['100% Real_']);
    assert.deepEqual(await names({ name: 'l_' }), ['100% Real_']);
  });

  await t.test('documento exacto solo con letras y dígitos', async () => {
    const doc = (value) => resolution.normalizeDocumentNumber(value);
    assert.deepEqual(await names({ documentNumber: doc('9167738lp') }), ['Juan Pérez Núñez']);
    assert.deepEqual(await names({ documentNumber: doc('91 67 738') }), ['Ernesto Quispe']);
    assert.deepEqual(await names({ documentNumber: doc('916773') }), [], 'no es búsqueda parcial');
    assert.deepEqual(await names({ name: 'ernesto', documentNumber: doc('9167738') }), ['Ernesto Quispe']);
    assert.deepEqual(await names({ name: 'juan', documentNumber: doc('9167738') }), [], 'ambos criterios');
  });

  await t.test('excluye eliminados, inactivos y otras organizaciones', async () => {
    assert.deepEqual(await names({ name: 'ernesto' }), ['Ernesto Quispe']);
    assert.deepEqual(await names({ name: 'juan perez', organizationId: otherOrgId }), ['Juan Pérez']);
    assert.deepEqual(await names({ name: 'quispe', organizationId: otherOrgId }), []);
  });

  await t.test('respeta el límite pedido', async () => {
    for (let i = 0; i < 8; i++) await add(`Lote${i}`, 'Masivo');
    assert.equal((await names({ name: 'masivo', limit: 6 })).length, 6);
    assert.deepEqual(await names({ name: 'masivo', limit: 2 }), ['Lote0 Masivo', 'Lote1 Masivo']);
  });
});

test('GET /patients/resolve por HTTP', { timeout: 60_000 }, async (t) => {
  let app;
  t.after(async () => {
    try {
      await app?.close();
    } finally {
      unlinkSync(keyPath);
      rmdirSync(directory);
    }
  });
  let currentPlan = parsePlanEntitlements({
    schemaVersion: 1,
    limits: { patients: 300 },
    features: { clinicalHistory: true, appointments: true },
  });
  const principal = {
    sub: randomUUID(),
    organizationId: randomUUID(),
    membershipId: randomUUID(),
    branchIds: [],
    permissions: ['dentistry:patients:read'],
  };
  const patient = (index) => ({
    id: randomUUID(),
    organizationId: principal.organizationId,
    firstName: `Ernesto${index}`,
    lastName: 'Quispe',
    phone: '70012345',
    email: 'privado@example.com',
    birthDate: new Date('1990-05-04T00:00:00.000Z'),
    sex: null,
    documentType: 'CI',
    documentNumber: '9167738',
    address: 'Calle privada',
    notes: 'nota clínica',
    status: 'ACTIVE',
    createdByMembershipId: principal.membershipId,
    updatedByMembershipId: null,
    deletedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  let available = [patient(0)];
  const calls = [];
  const repository = {
    async resolveCandidates(criteria) {
      calls.push(criteria);
      return available.slice(0, criteria.limit);
    },
    async findById() {
      throw new Error('resolve no debe caer en GET /patients/:id');
    },
  };
  class ResolveHttpTestModule {}
  Module({
    imports: [DentistryAuthModule],
    controllers: Reflect.getMetadata('controllers', PatientModule),
    providers: [
      ...Reflect.getMetadata('providers', PatientModule).map((provider) =>
        provider.provide === PatientRepository
          ? { provide: PatientRepository, useValue: repository }
          : provider,
      ),
      { provide: PlanEntitlementsReader, useValue: { read: async () => currentPlan } },
    ],
  })(ResolveHttpTestModule);
  app = await NestFactory.create(ResolveHttpTestModule, { logger: false });
  const { DentistrySessionReader } = await import('../dist/modules/auth/infrastructure/dentistry-session.reader.js');
  app.get(DentistrySessionReader).isActive = async () => true;
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  await app.listen(0, '127.0.0.1');
  const baseUrl = await app.getUrl();
  const token = (overrides = {}) => {
    const now = Math.floor(Date.now() / 1000);
    return new SignJWT({ sid: randomUUID(), ...principal, ...overrides })
      .setProtectedHeader({ alg: 'RS256', typ: 'at+jwt', kid: 'patient-resolve-test' })
      .setIssuer(process.env.JWT_ISSUER)
      .setAudience('dentistry-api')
      .setIssuedAt(now - 120)
      .setExpirationTime(now + 300)
      .setJti(randomUUID())
      .sign(privateKey);
  };
  const get = async (query, accessToken) => {
    const response = await fetch(`${baseUrl}/patients/resolve${query}`, {
      headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
    });
    return { status: response.status, body: await response.json() };
  };

  await t.test('exige token, permiso de lectura y el módulo de pacientes', async () => {
    assert.equal((await get('?name=ernesto')).status, 401);
    assert.equal(
      (await get('?name=ernesto', await token({ permissions: ['dentistry:patients:create'] }))).status,
      403,
    );
    currentPlan = parsePlanEntitlements({ schemaVersion: 1, features: { appointments: true } });
    const outOfPlan = await get('?name=ernesto', await token());
    assert.equal(outOfPlan.status, 403);
    assert.equal(outOfPlan.body.code, 'MODULE_NOT_IN_PLAN');
    currentPlan = parsePlanEntitlements({ schemaVersion: 1, features: { clinicalHistory: true } });
    assert.equal(calls.length, 0);
  });

  await t.test('400 sin criterios utilizables o con parámetros demasiado largos', async () => {
    const accessToken = await token();
    for (const query of ['', '?name=', '?name=a%20b', '?documentNumber=---', `?name=${'a'.repeat(101)}`, `?documentNumber=${'1'.repeat(21)}`]) {
      const result = await get(query, accessToken);
      assert.equal(result.status, 400, query);
    }
    const missing = await get('', accessToken);
    assert.equal(missing.body.code, 'RESOLVE_CRITERIA_REQUIRED');
    assert.equal(calls.length, 0);
  });

  await t.test('no la captura GET /patients/:id y responde datos enmascarados', async () => {
    const result = await get(
      `?name=Ernesto%20Quispe&documentNumber=91%2067%20738&organizationId=${randomUUID()}`,
      await token(),
    );
    assert.equal(result.status, 200);
    assert.deepEqual(result.body, {
      candidates: [
        {
          id: available[0].id,
          firstName: 'Ernesto0',
          lastName: 'Quispe',
          documentNumberMasked: '****738',
          birthDate: '1990-05-04',
          phoneMasked: '*****345',
        },
      ],
      hasMore: false,
    });
    assert.deepEqual(calls.at(-1), {
      organizationId: principal.organizationId,
      nameTokens: ['ernesto', 'quispe'],
      documentNumber: '9167738',
      limit: 6,
    });
    const raw = JSON.stringify(result.body);
    for (const secret of ['9167738', '70012345', 'privado@', 'Calle', 'nota']) {
      assert.ok(!raw.includes(secret), secret);
    }
  });

  await t.test('devuelve como máximo 5 candidatos e indica hasMore', async () => {
    const accessToken = await token();
    available = Array.from({ length: 6 }, (_, index) => patient(index));
    const many = await get('?name=quispe', accessToken);
    assert.equal(many.body.candidates.length, 5);
    assert.equal(many.body.hasMore, true);
    available = available.slice(0, 5);
    const exact = await get('?name=quispe', accessToken);
    assert.equal(exact.body.candidates.length, 5);
    assert.equal(exact.body.hasMore, false);
  });
});
