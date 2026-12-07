import 'reflect-metadata';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HttpException, ValidationPipe } from '@nestjs/common';
import { ReplaceMembershipBranchesUseCase } from '../dist/modules/user/application/use-case/replace-membership-branches.use-case.js';
import { PrismaMembershipBranchRepository } from '../dist/modules/user/infrastructure/prisma-membership-branch.repository.js';
import { PrismaUserRepository } from '../dist/modules/user/infrastructure/prisma-user.repository.js';
import { UserController } from '../dist/modules/user/presentation/http/user.controller.js';
import { ReplaceMembershipBranchesDto } from '../dist/modules/user/presentation/dto/replace-membership-branches.dto.js';
import { CORE_ACCESS_KEY } from '../dist/modules/auth/presentation/http/decorators/require-core-access.decorator.js';

// HAG-144: asignar sucursales a la membresía de un usuario existente.

const ADMIN_ORG = '00000000-0000-4000-8000-00000000a000';
const CLINIC = '00000000-0000-4000-8000-00000000c001';
const OTHER_CLINIC = '00000000-0000-4000-8000-00000000c002';
const CENTRO = '00000000-0000-4000-8000-0000000000d1';
const NORTE = '00000000-0000-4000-8000-0000000000d2';
const CERRADA = '00000000-0000-4000-8000-0000000000d3';
const VIEJA = '00000000-0000-4000-8000-0000000000d4';
const BORRADA = '00000000-0000-4000-8000-0000000000d5';
const AJENA = '00000000-0000-4000-8000-0000000000d6';

const CORE_ACTOR = '00000000-0000-4000-8000-0000000000a1';
const DENTIST = '00000000-0000-4000-8000-0000000000a2';
const CORE_PEER = '00000000-0000-4000-8000-0000000000a3';
const OUTSIDER = '00000000-0000-4000-8000-0000000000a4';

process.env.CORE_ADMIN_ORGANIZATION_ID = ADMIN_ORG;

const client = { ipAddress: '10.0.0.9', userAgent: 'core-test' };
const actor = {
  sub: CORE_ACTOR,
  sessionId: '00000000-0000-4000-8000-0000000000ff',
  membershipId: 'm-actor',
  organizationId: ADMIN_ORG,
  branchIds: [],
  permissions: [],
};
const now = new Date('2026-06-01T12:00:00Z');

function table(rows) {
  const matches = (row, filter) => Object.entries(filter).every(([key, value]) => row[key] === value);
  let seq = 0;
  return {
    rows,
    first: async (filter) => rows.find((row) => matches(row, filter)) ?? null,
    where: (filter) => ({
      all: async () => rows.filter((row) => matches(row, filter)).map((row) => ({ ...row })),
      first: async () => rows.find((row) => matches(row, filter)) ?? null,
      update: async (patch) => {
        for (const row of rows) if (matches(row, filter)) Object.assign(row, patch);
      },
    }),
    create: async (data) => {
      seq += 1;
      const row = { id: `new-${seq}`, deletedAt: null, createdAt: now, ...data };
      rows.push(row);
      return row;
    },
  };
}

const user = (id) => ({ id, email: `${id}@test`, firstName: 'N', lastName: 'A', phone: null, status: 'ACTIVE', emailVerifiedAt: null, deletedAt: null, createdAt: now, updatedAt: now });
const branch = (id, status = 'ACTIVE', extra = {}) => ({ id, organizationId: CLINIC, name: `Sede ${id.slice(-2)}`, status, deletedAt: null, ...extra });

function harness({ actorPermissions = ['users:update', 'roles:update'] } = {}) {
  const orm = { core: {
    User: table([user(CORE_ACTOR), user(DENTIST), user(CORE_PEER), user(OUTSIDER)]),
    Organization: table([
      { id: ADMIN_ORG, status: 'ACTIVE', deletedAt: null },
      { id: CLINIC, status: 'ACTIVE', deletedAt: null },
      { id: OTHER_CLINIC, status: 'ACTIVE', deletedAt: null },
    ]),
    OrganizationMembership: table([
      { id: 'm-actor', userId: CORE_ACTOR, organizationId: ADMIN_ORG, status: 'ACTIVE', deletedAt: null },
      { id: 'm-dentist', userId: DENTIST, organizationId: CLINIC, status: 'SUSPENDED', deletedAt: null },
      { id: 'm-peer', userId: CORE_PEER, organizationId: ADMIN_ORG, status: 'ACTIVE', deletedAt: null },
      { id: 'm-peer-clinic', userId: CORE_PEER, organizationId: CLINIC, status: 'INVITED', deletedAt: null },
      { id: 'm-outsider', userId: OUTSIDER, organizationId: OTHER_CLINIC, status: 'ACTIVE', deletedAt: null },
    ]),
    Branch: table([
      branch(CENTRO),
      branch(NORTE),
      branch(CERRADA, 'INACTIVE'),
      branch(VIEJA, 'INACTIVE'),
      branch(BORRADA, 'ACTIVE', { deletedAt: now }),
      branch(AJENA, 'ACTIVE', { organizationId: OTHER_CLINIC }),
    ]),
    OrganizationMembershipBranch: table([
      { id: 'mb-centro', membershipId: 'm-dentist', branchId: CENTRO, deletedAt: null, createdAt: now },
      { id: 'mb-vieja', membershipId: 'm-dentist', branchId: VIEJA, deletedAt: null, createdAt: now },
      { id: 'mb-old', membershipId: 'm-dentist', branchId: NORTE, deletedAt: new Date('2026-01-01'), createdAt: now },
    ]),
    AuditLog: table([]),
  } };
  const locks = [];
  const tx = { orm, execute: async () => { locks.push('lock'); } };
  const prisma = { orm, transaction: async (work) => work(tx) };
  const users = new PrismaUserRepository(prisma, null);
  const permissions = { async hasPermission(_principal, code) { return actorPermissions.includes(code); } };
  const useCase = new ReplaceMembershipBranchesUseCase(users, new PrismaMembershipBranchRepository(prisma), permissions);
  const run = (branchIds, targetUserId = DENTIST, organizationId = CLINIC) =>
    useCase.execute({ organizationId, targetUserId, branchIds, actor }, client, now);
  const active = () => orm.core.OrganizationMembershipBranch.rows
    .filter((row) => row.membershipId === 'm-dentist' && row.deletedAt === null)
    .map((row) => row.branchId)
    .sort();
  return { orm, locks, run, active };
}

async function rejectsWith(promise, status, code) {
  await assert.rejects(promise, (error) => {
    assert.ok(error instanceof HttpException, String(error));
    assert.equal(error.getStatus(), status);
    assert.equal(error.getResponse().code, code);
    return true;
  });
}

test('reemplaza las sucursales con los bloqueos tomados, retira con deletedAt y audita', async () => {
  const { orm, locks, run, active } = harness();
  const result = await run([NORTE, NORTE.toUpperCase(), VIEJA]);

  assert.equal(result.changed, true);
  assert.deepEqual(result.added, [NORTE]);
  assert.deepEqual(result.removed, [CENTRO]);
  assert.deepEqual(result.branches.map((item) => [item.id, item.status]), [[NORTE, 'ACTIVE'], [VIEJA, 'INACTIVE']]);
  assert.deepEqual(active(), [NORTE, VIEJA].sort());
  assert.equal(orm.core.OrganizationMembershipBranch.rows.find((row) => row.id === 'mb-centro').deletedAt, now);
  assert.deepEqual(locks, ['lock', 'lock']);

  const [audit] = orm.core.AuditLog.rows;
  assert.equal(audit.action, 'MEMBERSHIP_BRANCHES_REPLACED');
  assert.equal(audit.resourceId, 'm-dentist');
  assert.equal(audit.userId, CORE_ACTOR);
  assert.equal(audit.organizationId, CLINIC);
  assert.deepEqual(audit.metadata, {
    schemaVersion: 1,
    targetUserId: DENTIST,
    before: [CENTRO, VIEJA],
    after: [NORTE, VIEJA],
    added: [NORTE],
    removed: [CENTRO],
  });
});

test('la misma lista no escribe nada', async () => {
  const { orm, run } = harness();
  const result = await run([VIEJA, CENTRO]);
  assert.equal(result.changed, false);
  assert.equal(orm.core.AuditLog.rows.length, 0);
});

test('el login usa las sucursales nuevas', async () => {
  const { orm, run } = harness();
  // La membresía está suspendida en el arnés; se activa para poder iniciar sesión.
  orm.core.OrganizationMembership.rows.find((row) => row.id === 'm-dentist').status = 'ACTIVE';
  orm.core.UserCredential = table([{ id: 'c', userId: DENTIST, passwordHash: 'h', passwordChangedAt: null, lockedUntil: null, failedAttempts: 0, deletedAt: null }]);
  orm.core.OrganizationMembershipRole = table([]);
  const users = new PrismaUserRepository({ orm }, null);

  await run([NORTE]);
  const record = await users.findAuthRecord(`${DENTIST}@test`);
  assert.deepEqual(record.branchIds, [NORTE]);
});

test('sucursales no válidas: 400 con código y sin cambios', async () => {
  const { orm, run, active } = harness();
  const before = active();
  await rejectsWith(run([]), 400, 'BRANCH_REQUIRED');
  // Solo inactivas ya asignadas: el usuario no tendría dónde trabajar.
  await rejectsWith(run([VIEJA]), 400, 'BRANCH_REQUIRED');
  await rejectsWith(run([CENTRO, CERRADA]), 400, 'BRANCH_INACTIVE');
  for (const id of [BORRADA, AJENA, '00000000-0000-4000-8000-0000000000ee']) {
    await rejectsWith(run([CENTRO, id]), 400, 'INVALID_BRANCH');
  }
  assert.deepEqual(active(), before);
  assert.equal(orm.core.AuditLog.rows.length, 0);
});

test('reglas del actor y de la membresía como en HAG-130', async () => {
  const { run } = harness({ actorPermissions: ['users:update'] });
  await rejectsWith(run([CENTRO], CORE_ACTOR, ADMIN_ORG), 403, 'MEMBERSHIP_CHANGE_SELF');
  await rejectsWith(run([CENTRO], CORE_PEER), 403, 'MEMBERSHIP_CHANGE_FORBIDDEN');
  await rejectsWith(run([CENTRO], OUTSIDER), 404, 'MEMBERSHIP_NOT_FOUND');

  const withRoles = harness();
  const result = await withRoles.run([CENTRO], CORE_PEER);
  assert.deepEqual(result.added, [CENTRO]);
});

test('la ruta exige users:update y el DTO valida UUID y tamaño', async () => {
  assert.equal(Reflect.getMetadata(CORE_ACCESS_KEY, UserController.prototype.replaceMembershipBranches), 'users:update');

  const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
  const meta = { type: 'body', metatype: ReplaceMembershipBranchesDto };
  await pipe.transform({ branchIds: [CENTRO, CENTRO] }, meta);
  await pipe.transform({ branchIds: [] }, meta);
  for (const bad of [{}, { branchIds: 'x' }, { branchIds: ['no-uuid'] }, { branchIds: Array(21).fill(CENTRO) }, { branchIds: [CENTRO], extra: 1 }]) {
    await assert.rejects(pipe.transform(bad, meta), (error) => error.getStatus() === 400);
  }
});
