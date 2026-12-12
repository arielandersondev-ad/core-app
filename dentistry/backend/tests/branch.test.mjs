import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Module, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { SignJWT } from 'jose';

// HAG-103: sucursales asignadas para "Mi clínica" (GET /branches).

/** ORM mínimo en memoria: where({igualdad}) o where(m => m.campo.in([...])), first, all. */
function table(rows) {
  const matches = (row, filter) =>
    Object.entries(filter ?? {}).every(([key, value]) => row[key] === value);
  const query = (predicates) => ({
    where(filter) {
      let predicate;
      if (typeof filter === 'function') {
        const fields = new Proxy({}, { get: (_, field) => ({ in: (values) => ({ field, values }) }) });
        const { field, values } = filter(fields);
        predicate = (row) => values.includes(row[field]);
      } else {
        predicate = (row) => matches(row, filter);
      }
      return query([...predicates, predicate]);
    },
    all: async () => rows.filter((row) => predicates.every((p) => p(row))),
    first: async (filter) =>
      rows.find((row) => predicates.every((p) => p(row)) && matches(row, filter)) ?? null,
  });
  return query([]);
}

function seedCore() {
  const organizationId = randomUUID();
  const otherOrganizationId = randomUUID();
  const branch = (name, overrides = {}) => ({
    id: randomUUID(),
    organizationId,
    name,
    timezone: 'America/Lima',
    status: 'ACTIVE',
    deletedAt: null,
    ...overrides,
  });
  const centro = branch('Centro', { timezone: 'no/zone' });
  const norte = branch('Norte');
  const sur = branch('Sur');
  const closed = branch('Cerrada', { status: 'INACTIVE' });
  const foreign = branch('Ajena', { organizationId: otherOrganizationId });

  const owner = { id: randomUUID(), organizationId, deletedAt: null };
  const foreignMembership = { id: randomUUID(), organizationId: otherOrganizationId, deletedAt: null };
  const at = (day) => new Date(`2026-11-0${day}T12:00:00Z`);
  const assignment = (membership, target, day, overrides = {}) => ({
    id: randomUUID(),
    membershipId: membership.id,
    branchId: target.id,
    createdAt: at(day),
    deletedAt: null,
    ...overrides,
  });
  const assignments = [
    // Orden de inserción distinto del cronológico: el directorio ordena por createdAt.
    assignment(owner, norte, 3),
    assignment(owner, centro, 1),
    assignment(owner, closed, 2),
    assignment(owner, sur, 4, { deletedAt: new Date() }),
    assignment(owner, foreign, 5),
    assignment(foreignMembership, foreign, 1),
  ];
  const core = {
    Organization: table([
      { id: organizationId, timezone: 'America/La_Paz' },
      { id: otherOrganizationId, timezone: 'America/Bogota' },
    ]),
    OrganizationMembership: table([owner, foreignMembership]),
    OrganizationMembershipBranch: table(assignments),
    Branch: table([centro, norte, sur, closed, foreign]),
  };
  return { core, organizationId, otherOrganizationId, owner, foreignMembership, branches: { centro, norte, foreign } };
}

const { PrismaBranchDirectory } = await import('../dist/modules/branch/infrastructure/prisma-branch.directory.js');
const { ListMyBranchesUseCase } = await import('../dist/modules/branch/application/use-case/list-my-branches.use-case.js');

test('el directorio lista solo sucursales activas asignadas, en el orden de asignación de Core', async () => {
  const { core, organizationId, owner, branches } = seedCore();
  const directory = new PrismaBranchDirectory({ orm: { core } });
  const result = await directory.assignedTo(organizationId, owner.id);

  assert.deepEqual(result, [
    // Zona inválida en la sucursal: se usa la de la organización.
    { id: branches.centro.id, name: 'Centro', timeZone: 'America/La_Paz' },
    { id: branches.norte.id, name: 'Norte', timeZone: 'America/Lima' },
  ]);
});

test('el directorio no cruza organizaciones', async () => {
  const { core, organizationId, otherOrganizationId, owner, foreignMembership, branches } = seedCore();
  const directory = new PrismaBranchDirectory({ orm: { core } });

  // Membresía de otra organización con el organizationId del token: nada.
  assert.deepEqual(await directory.assignedTo(organizationId, foreignMembership.id), []);
  // La membresía propia pedida con otra organización: nada.
  assert.deepEqual(await directory.assignedTo(otherOrganizationId, owner.id), []);
  const foreign = await directory.assignedTo(otherOrganizationId, foreignMembership.id);
  assert.deepEqual(foreign.map((branch) => branch.id), [branches.foreign.id]);
});

test('el caso de uso marca la sucursal activa del token y no inventa una si dejó de estar asignada', async () => {
  const [a, b] = [randomUUID(), randomUUID()];
  const directory = {
    assignedTo: async () => [
      { id: a, name: 'Centro', timeZone: 'America/La_Paz' },
      { id: b, name: 'Norte', timeZone: 'America/La_Paz' },
    ],
  };
  const useCase = new ListMyBranchesUseCase(directory);
  const active = await useCase.execute({ organizationId: 'o', membershipId: 'm', tokenBranchIds: [b] });
  assert.equal(active.activeBranchId, b);
  assert.deepEqual(active.branches.map((branch) => branch.isActive), [false, true]);

  const stale = await useCase.execute({ organizationId: 'o', membershipId: 'm', tokenBranchIds: [randomUUID()] });
  assert.equal(stale.activeBranchId, null);
  assert.ok(stale.branches.every((branch) => !branch.isActive));
});

test('GET /branches exige JWT y el permiso dentistry:branches:switch', { timeout: 60_000 }, async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'branch-http-'));
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const keyPath = join(directory, 'public.pem');
  writeFileSync(keyPath, publicKey.export({ type: 'spki', format: 'pem' }));
  let app;
  let db;
  t.after(async () => {
    try {
      await app?.close();
      await db?.close();
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
  Object.assign(process.env, {
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://isolated:isolated@127.0.0.1:1/never_connect',
    FRONTEND_URL: 'http://127.0.0.1:3000',
    JWT_PUBLIC_KEY_PATH: keyPath,
    JWT_ISSUER: 'branch-http-tests',
    JWT_DENTISTRY_AUDIENCE: 'dentistry-api',
  });
  const { BranchModule } = await import('../dist/modules/branch/branch.module.js');
  const { BranchDirectory } = await import('../dist/modules/branch/domain/repositories/branch.directory.js');
  const { DentistryAuthModule } = await import('../dist/modules/auth/dentistry-auth.module.js');
  ({ db } = await import('../dist/prisma/db.js'));

  const active = randomUUID();
  const principal = {
    sub: randomUUID(),
    organizationId: randomUUID(),
    membershipId: randomUUID(),
    branchIds: [active],
    permissions: ['dentistry:branches:switch'],
  };
  const calls = [];
  const fakeDirectory = {
    assignedTo: async (organizationId, membershipId) => {
      calls.push([organizationId, membershipId]);
      return [
        { id: active, name: 'Centro', timeZone: 'America/La_Paz' },
        { id: randomUUID(), name: 'Norte', timeZone: 'America/La_Paz' },
      ];
    },
  };

  class BranchHttpTestModule {}
  Module({
    imports: [DentistryAuthModule],
    controllers: Reflect.getMetadata('controllers', BranchModule),
    providers: Reflect.getMetadata('providers', BranchModule).map((provider) =>
      provider.provide === BranchDirectory ? { provide: BranchDirectory, useValue: fakeDirectory } : provider,
    ),
  })(BranchHttpTestModule);
  app = await NestFactory.create(BranchHttpTestModule, { logger: false });
  const { DentistrySessionReader } = await import('../dist/modules/auth/infrastructure/dentistry-session.reader.js');
  const sid = randomUUID();
  const session = { userId: principal.sub, revokedAt: null, expiresAt: new Date(Date.now() + 60_000) };
  let activeMembership = true;
  const sessions = new DentistrySessionReader({ orm: { core: {
    AuthSession: { first: async ({ id }) => id === sid ? session : null },
    OrganizationMembership: { where: (args) => ({ first: async () =>
      activeMembership && args.userId === principal.sub && args.organizationId === principal.organizationId &&
      args.id === principal.membershipId && args.status === 'ACTIVE' && args.deletedAt === null ? args : null }) },
  } } });
  app.get(DentistrySessionReader).isActive = sessions.isActive.bind(sessions);
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  await app.listen(0, '127.0.0.1');
  const baseUrl = await app.getUrl();

  const token = (overrides = {}) => {
    const now = Math.floor(Date.now() / 1000);
    return new SignJWT({ sid, ...principal, ...overrides })
      .setProtectedHeader({ alg: 'RS256', typ: 'at+jwt', kid: 'branch-http-test' })
      .setSubject(principal.sub)
      .setIssuer('branch-http-tests')
      .setAudience('dentistry-api')
      .setIssuedAt(now - 60)
      .setExpirationTime(now + 300)
      .setJti(randomUUID())
      .sign(privateKey);
  };
  const get = async (accessToken) => {
    const response = await fetch(`${baseUrl}/branches`, {
      headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
    });
    return { status: response.status, body: await response.json() };
  };

  assert.equal((await get()).status, 401);
  assert.equal((await get(await token({ permissions: ['dentistry:appointments:read'] }))).status, 403);
  assert.equal(calls.length, 0);

  const ok = await get(await token());
  assert.equal(ok.status, 200);
  assert.equal(ok.body.activeBranchId, active);
  assert.deepEqual(ok.body.branches.map((branch) => [branch.name, branch.isActive]), [
    ['Centro', true],
    ['Norte', false],
  ]);
  // Siempre la organización y la membresía del token.
  assert.deepEqual(calls, [[principal.organizationId, principal.membershipId]]);

  const jwt = await token();
  for (const overrides of [{ sid: undefined }, { sid: randomUUID() }, { organizationId: randomUUID() }]) {
    assert.equal((await get(await token(overrides))).status, 401);
  }
  activeMembership = false;
  assert.equal((await get(jwt)).status, 401);
  session.revokedAt = new Date();
  activeMembership = true;
  assert.equal((await get(jwt)).status, 401, 'reactivar no revive una sesión revocada');
  session.revokedAt = null;
  session.expiresAt = new Date(0);
  assert.equal((await get(jwt)).status, 401);
  assert.equal(calls.length, 1);
});
