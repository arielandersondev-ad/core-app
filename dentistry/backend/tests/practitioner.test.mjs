import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Module, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { SignJWT } from 'jose';

// HAG-93: directorio de profesionales (GET /practitioners).

/** ORM mínimo en memoria: where({igualdad}) o where(m => m.campo.in([...])), first, all. */
function table(rows) {
  const query = (predicates) => ({
    where(filter) {
      let predicate;
      if (typeof filter === 'function') {
        // m => m.campo.in(valores): se captura { field, values } una sola vez.
        const fields = new Proxy({}, { get: (_, field) => ({ in: (values) => ({ field, values }) }) });
        const { field, values } = filter(fields);
        predicate = (row) => values.includes(row[field]);
      } else {
        predicate = (row) => Object.entries(filter).every(([key, value]) => row[key] === value);
      }
      return query([...predicates, predicate]);
    },
    all: async () => rows.filter((row) => predicates.every((p) => p(row))),
    first: async (filter) =>
      rows.find(
        (row) =>
          predicates.every((p) => p(row)) &&
          Object.entries(filter ?? {}).every(([key, value]) => row[key] === value),
      ) ?? null,
  });
  return query([]);
}

function seedCore() {
  const organizationId = randomUUID();
  const otherOrganizationId = randomUUID();
  const ids = () => randomUUID();
  const centro = { id: ids(), organizationId, status: 'ACTIVE', deletedAt: null };
  const norte = { id: ids(), organizationId, status: 'ACTIVE', deletedAt: null };
  const closed = { id: ids(), organizationId, status: 'INACTIVE', deletedAt: null };
  const foreignBranch = { id: ids(), organizationId: otherOrganizationId, status: 'ACTIVE', deletedAt: null };

  const clinical = { id: ids(), code: 'dentistry:encounters:create' };
  const reception = { id: ids(), code: 'dentistry:appointments:create' };

  const dentistRole = { id: ids(), organizationId, name: 'Odontólogo', deletedAt: null };
  const globalOwner = { id: ids(), organizationId: null, name: 'Propietario', deletedAt: null };
  const receptionRole = { id: ids(), organizationId, name: 'Recepción', deletedAt: null };
  const deletedRole = { id: ids(), organizationId, name: 'Retirado', deletedAt: new Date() };
  const foreignRole = { id: ids(), organizationId: otherOrganizationId, name: 'Ajeno', deletedAt: null };

  const users = [];
  const memberships = [];
  const membershipBranches = [];
  const membershipRoles = [];
  function member(name, { org = organizationId, status = 'ACTIVE', userStatus = 'ACTIVE', roles, branches, branchDeleted = false }) {
    const [firstName, lastName] = name.split(' ');
    const user = { id: ids(), firstName, lastName, status: userStatus, deletedAt: null };
    const membership = { id: ids(), userId: user.id, organizationId: org, status, deletedAt: null };
    users.push(user);
    memberships.push(membership);
    for (const branch of branches) {
      membershipBranches.push({ id: ids(), membershipId: membership.id, branchId: branch.id, deletedAt: branchDeleted ? new Date() : null });
    }
    for (const role of roles) {
      membershipRoles.push({ id: ids(), membershipId: membership.id, roleId: role.id, deletedAt: null });
    }
    return membership.id;
  }

  const people = {
    dentistCentro: member('Laura Vega', { roles: [dentistRole], branches: [centro] }),
    ownerBoth: member('Andrés Rojas', { roles: [globalOwner, dentistRole], branches: [centro, norte] }),
    receptionist: member('Rita Paz', { roles: [receptionRole], branches: [centro] }),
    invited: member('Iván Soto', { status: 'INVITED', roles: [dentistRole], branches: [centro] }),
    disabledUser: member('Dora Luna', { userStatus: 'DISABLED', roles: [dentistRole], branches: [centro] }),
    deletedRoleOnly: member('Ema Ruiz', { roles: [deletedRole], branches: [centro] }),
    removedFromBranch: member('Raúl Mora', { roles: [dentistRole], branches: [centro], branchDeleted: true }),
    closedBranchOnly: member('Cora Gil', { roles: [dentistRole], branches: [closed] }),
    foreign: member('Fede Ajeno', { org: otherOrganizationId, roles: [foreignRole], branches: [foreignBranch] }),
  };

  const rolePermissions = [dentistRole, globalOwner, deletedRole, foreignRole].map((role) => ({
    id: ids(), roleId: role.id, permissionId: clinical.id,
  }));
  rolePermissions.push({ id: ids(), roleId: receptionRole.id, permissionId: reception.id });

  const core = {
    Permission: table([clinical, reception]),
    Branch: table([centro, norte, closed, foreignBranch]),
    Role: table([dentistRole, globalOwner, receptionRole, deletedRole, foreignRole]),
    RolePermission: table(rolePermissions),
    OrganizationMembershipBranch: table(membershipBranches),
    OrganizationMembershipRole: table(membershipRoles),
    OrganizationMembership: table(memberships),
    User: table(users),
  };
  return { core, organizationId, otherOrganizationId, branches: { centro, norte, closed, foreignBranch }, people };
}

const { PrismaPractitionerDirectory } = await import(
  '../dist/modules/practitioner/infrastructure/prisma-practitioner.directory.js'
);

test('el directorio solo incluye membresías activas con rol clínico vigente en las sucursales pedidas', async () => {
  const { core, organizationId, branches, people } = seedCore();
  const directory = new PrismaPractitionerDirectory({ orm: { core } });

  const all = await directory.list({
    organizationId,
    branchIds: [branches.centro.id, branches.norte.id, branches.closed.id],
  });
  assert.deepEqual(
    all.map((p) => p.membershipId),
    [people.ownerBoth, people.dentistCentro], // ordenado por nombre: Andrés, Laura
  );
  const owner = all.find((p) => p.membershipId === people.ownerBoth);
  assert.equal(owner.displayName, 'Andrés Rojas');
  assert.equal(owner.roleName, 'Odontólogo'); // primer rol clínico por nombre
  assert.deepEqual(owner.branchIds, [branches.centro.id, branches.norte.id].sort());
  assert.deepEqual(Object.keys(owner).sort(), ['branchIds', 'displayName', 'membershipId', 'roleName']);

  const norte = await directory.list({ organizationId, branchIds: [branches.norte.id] });
  assert.deepEqual(norte.map((p) => p.membershipId), [people.ownerBoth]);
  assert.deepEqual(norte[0].branchIds, [branches.norte.id]);
});

test('el directorio no cruza organizaciones aunque se pidan sucursales ajenas', async () => {
  const { core, organizationId, otherOrganizationId, branches, people } = seedCore();
  const directory = new PrismaPractitionerDirectory({ orm: { core } });

  assert.deepEqual(
    await directory.list({ organizationId, branchIds: [branches.foreignBranch.id] }),
    [],
  );
  const foreign = await directory.list({
    organizationId: otherOrganizationId,
    branchIds: [branches.foreignBranch.id, branches.centro.id],
  });
  assert.deepEqual(foreign.map((p) => p.membershipId), [people.foreign]);
  assert.deepEqual(await directory.list({ organizationId, branchIds: [] }), []);
});

test(
  'GET /practitioners aplica JWT, permiso y sucursales del token',
  { timeout: 60_000 },
  async (t) => {
    const directory = mkdtempSync(join(tmpdir(), 'practitioner-http-'));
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
      JWT_ISSUER: 'practitioner-http-tests',
      JWT_DENTISTRY_AUDIENCE: 'dentistry-api',
    });
    const { PractitionerModule } = await import('../dist/modules/practitioner/practitioner.module.js');
    const { PractitionerDirectory } = await import(
      '../dist/modules/practitioner/domain/repositories/practitioner.directory.js'
    );
    const { DentistryAuthModule } = await import('../dist/modules/auth/dentistry-auth.module.js');
    ({ db } = await import('../dist/prisma/db.js'));
    const { PlanEntitlementsReader } = await import(
      '../dist/modules/auth/application/ports/plan-entitlements.reader.js'
    );
    const { parsePlanEntitlements } = await import(
      '../dist/modules/auth/application/contracts/plan-entitlements.js'
    );
    // HAG-105: el directorio exige el módulo de agenda del plan vigente.
    const planWith = (appointments) =>
      parsePlanEntitlements({
        schemaVersion: 1,
        limits: { patients: 300, members: 2, branches: 2 },
        features: { clinicalHistory: true, appointments, procedureNotes: true },
      });
    let currentPlan = planWith(true);

    const branchA = randomUUID();
    const branchB = randomUUID();
    const principal = {
      sub: randomUUID(),
      organizationId: randomUUID(),
      membershipId: randomUUID(),
      branchIds: [branchA, branchB],
      permissions: ['dentistry:appointments:read'],
    };
    const calls = [];
    const fakeDirectory = {
      list: async (scope) => {
        calls.push(scope);
        return [{ membershipId: randomUUID(), displayName: 'Laura Vega', roleName: 'Odontólogo', branchIds: scope.branchIds }];
      },
    };

    class PractitionerHttpTestModule {}
    Module({
      imports: [DentistryAuthModule],
      controllers: Reflect.getMetadata('controllers', PractitionerModule),
      providers: [
        ...Reflect.getMetadata('providers', PractitionerModule).map((provider) =>
          provider.provide === PractitionerDirectory
            ? { provide: PractitionerDirectory, useValue: fakeDirectory }
            : provider,
        ),
        { provide: PlanEntitlementsReader, useValue: { read: async () => currentPlan } },
      ],
    })(PractitionerHttpTestModule);
    app = await NestFactory.create(PractitionerHttpTestModule, { logger: false });
    const { DentistrySessionReader } = await import('../dist/modules/auth/infrastructure/dentistry-session.reader.js');
    app.get(DentistrySessionReader).isActive = async () => true;
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.listen(0, '127.0.0.1');
    const baseUrl = await app.getUrl();

    const token = (overrides = {}) => {
      const now = Math.floor(Date.now() / 1000);
      return new SignJWT({ sid: randomUUID(), ...principal, ...overrides })
        .setProtectedHeader({ alg: 'RS256', typ: 'at+jwt', kid: 'practitioner-http-test' })
        .setSubject(principal.sub)
        .setIssuer('practitioner-http-tests')
        .setAudience('dentistry-api')
        .setIssuedAt(now - 60)
        .setExpirationTime(now + 300)
        .setJti(randomUUID())
        .sign(privateKey);
    };
    const get = async (path, accessToken) => {
      const response = await fetch(baseUrl + path, {
        headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
      });
      return { status: response.status, body: await response.json() };
    };

    assert.equal((await get('/practitioners')).status, 401);
    assert.equal(
      (await get('/practitioners', await token({ permissions: ['dentistry:patients:read'] }))).status,
      403,
    );
    assert.equal(calls.length, 0);

    const all = await get('/practitioners', await token());
    assert.equal(all.status, 200);
    assert.equal(all.body[0].displayName, 'Laura Vega');
    assert.deepEqual(calls.at(-1), { organizationId: principal.organizationId, branchIds: [branchA, branchB] });

    const filtered = await get(`/practitioners?branchId=${branchB}`, await token());
    assert.equal(filtered.status, 200);
    assert.deepEqual(calls.at(-1), { organizationId: principal.organizationId, branchIds: [branchB] });

    const callsBefore = calls.length;
    assert.equal((await get(`/practitioners?branchId=${randomUUID()}`, await token())).status, 403);
    assert.equal((await get('/practitioners?branchId=no-uuid', await token())).status, 400);
    assert.equal(calls.length, callsBefore);

    // Token sin sucursales: lista vacía sin consultar el directorio.
    const none = await get('/practitioners', await token({ branchIds: [] }));
    assert.deepEqual(none, { status: 200, body: [] });
    assert.equal(calls.length, callsBefore);

    // Plan sin agenda, o sin plan vigente: 403 MODULE_NOT_IN_PLAN sin consultar el directorio.
    currentPlan = planWith(false);
    const blocked = await get('/practitioners', await token());
    assert.equal(blocked.status, 403);
    assert.equal(blocked.body.code, 'MODULE_NOT_IN_PLAN');
    assert.equal(blocked.body.module, 'appointments');
    currentPlan = null;
    assert.equal((await get('/practitioners', await token())).status, 403);
    assert.equal(calls.length, callsBefore);
  },
);

// HAG-99: nombres de autor (quién cobró / quién anuló) para registros históricos.
const { PrismaMemberDirectory } = await import(
  '../dist/modules/practitioner/infrastructure/prisma-member.directory.js'
);

test('el directorio de miembros nombra a cualquier membresía de la organización, sin filtrar por estado ni rol', async () => {
  const { core, organizationId, people } = seedCore();
  const directory = new PrismaMemberDirectory({ orm: { core } });
  const unknown = randomUUID();

  const names = await directory.displayNames(organizationId, [
    people.receptionist, // sin rol clínico: también cobra
    people.invited, // membresía no activa
    people.disabledUser, // usuario deshabilitado hoy
    people.foreign, // otra organización: no se revela
    unknown,
    people.receptionist, // repetido
  ]);
  assert.deepEqual(
    Object.fromEntries(names),
    {
      [people.receptionist]: 'Rita Paz',
      [people.invited]: 'Iván Soto',
      [people.disabledUser]: 'Dora Luna',
    },
  );
  assert.equal((await directory.displayNames(organizationId, [])).size, 0);
});
