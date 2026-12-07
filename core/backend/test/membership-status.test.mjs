import test from 'node:test';
import assert from 'node:assert/strict';
import { HttpException, UnauthorizedException, ValidationPipe } from '@nestjs/common';
import { ChangeMembershipStatusUseCase } from '../dist/modules/user/application/use-case/change-membership-status.use-case.js';
import { PrismaMembershipStatusRepository } from '../dist/modules/user/infrastructure/prisma-membership-status.repository.js';
import { PrismaUserRepository } from '../dist/modules/user/infrastructure/prisma-user.repository.js';
import { UserController } from '../dist/modules/user/presentation/http/user.controller.js';
import {
  MembershipStatusChangeDto,
  MembershipStatusParamsDto,
} from '../dist/modules/user/presentation/dto/membership-status.dto.js';
import { CORE_ACCESS_KEY } from '../dist/modules/auth/presentation/http/decorators/require-core-access.decorator.js';
import { LoginUseCase } from '../dist/modules/auth/application/use-case/login.use-case.js';
import { RefreshSessionUseCase } from '../dist/modules/auth/application/use-case/refresh-session.use-case.js';
import { AuthSessionIssuer } from '../dist/modules/auth/application/services/auth-session-issuer.js';
import { TOKEN_AUDIENCES } from '../dist/modules/auth/application/contracts/token-audience.js';

// HAG-130: suspender, reactivar y dar de baja membresías desde Core.

const ADMIN_ORG = '00000000-0000-4000-8000-00000000a000';
const CLINIC = '00000000-0000-4000-8000-00000000c001';
const OTHER_CLINIC = '00000000-0000-4000-8000-00000000c002';
const BRANCH = '00000000-0000-4000-8000-0000000000d1';
const OWNER_ROLE = '00000000-0000-4000-8000-0000000000e1';
const DENTIST_ROLE = '00000000-0000-4000-8000-0000000000e2';
const CORE_ADMIN_ROLE = '00000000-0000-4000-8000-0000000000e3';
const ASSIGN_PERMISSION = '00000000-0000-4000-8000-0000000000f1';
const USERS_UPDATE_PERMISSION = '00000000-0000-4000-8000-0000000000f2';

const CORE_ACTOR = '00000000-0000-4000-8000-0000000000a1';
const OWNER = '00000000-0000-4000-8000-0000000000a2';
const DENTIST = '00000000-0000-4000-8000-0000000000a3';
const CORE_PEER = '00000000-0000-4000-8000-0000000000a4';
const INVITED = '00000000-0000-4000-8000-0000000000a5';

const M = {
  coreActor: '00000000-0000-4000-8000-0000000000b1',
  owner: '00000000-0000-4000-8000-0000000000b2',
  dentist: '00000000-0000-4000-8000-0000000000b3',
  corePeer: '00000000-0000-4000-8000-0000000000b4',
  invited: '00000000-0000-4000-8000-0000000000b5',
  dentistOther: '00000000-0000-4000-8000-0000000000b6',
};

process.env.CORE_ADMIN_ORGANIZATION_ID = ADMIN_ORG;

const client = { ipAddress: '10.0.0.9', userAgent: 'core-test' };
const actor = {
  sub: CORE_ACTOR,
  sessionId: '00000000-0000-4000-8000-0000000000ff',
  membershipId: M.coreActor,
  organizationId: ADMIN_ORG,
  branchIds: [],
  permissions: [],
};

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
      updateAndCount: async (patch) => {
        let count = 0;
        for (const row of rows) if (matches(row, filter)) { Object.assign(row, patch); count += 1; }
        return count;
      },
    }),
    create: async (data) => {
      seq += 1;
      const row = { id: `00000000-0000-4000-9000-${String(rows.length + seq).padStart(12, '0')}`, deletedAt: null, createdAt: new Date(), ...data };
      rows.push(row);
      return row;
    },
  };
}

const user = (id, email) => ({ id, email, firstName: 'N', lastName: 'A', phone: null, status: 'ACTIVE', emailVerifiedAt: null, deletedAt: null, createdAt: new Date(), updatedAt: new Date() });
const membership = (id, userId, organizationId, status = 'ACTIVE') => ({ id, userId, organizationId, status, deletedAt: null, createdAt: new Date() });
const link = (id, membershipId, extra) => ({ id, membershipId, deletedAt: null, createdAt: new Date('2026-01-01'), ...extra });

function harness({ actorPermissions = ['users:update', 'roles:update'], secondOwner = false } = {}) {
  const orm = { core: {
    User: table([
      user(CORE_ACTOR, 'actor@core.test'),
      user(OWNER, 'owner@clinic.test'),
      user(DENTIST, 'dentist@clinic.test'),
      user(CORE_PEER, 'peer@core.test'),
      user(INVITED, 'invited@clinic.test'),
    ]),
    UserCredential: table([
      { id: 'cred-dentist', userId: DENTIST, passwordHash: 'hash:Secreto123', passwordChangedAt: null, lockedUntil: null, failedAttempts: 0, deletedAt: null },
    ]),
    Organization: table([
      { id: ADMIN_ORG, status: 'ACTIVE', deletedAt: null, name: 'Core' },
      { id: CLINIC, status: 'ACTIVE', deletedAt: null, name: 'Clínica' },
      { id: OTHER_CLINIC, status: 'ACTIVE', deletedAt: null, name: 'Otra' },
    ]),
    Branch: table([{ id: BRANCH, organizationId: CLINIC, status: 'ACTIVE', deletedAt: null, name: 'Sede' }]),
    OrganizationMembership: table([
      membership(M.coreActor, CORE_ACTOR, ADMIN_ORG),
      membership(M.owner, OWNER, CLINIC),
      membership(M.dentist, DENTIST, CLINIC),
      membership(M.corePeer, CORE_PEER, ADMIN_ORG),
      membership(M.invited, INVITED, CLINIC, 'INVITED'),
      ...(secondOwner ? [] : []),
    ]),
    OrganizationMembershipBranch: table([
      link('mb-dentist', M.dentist, { branchId: BRANCH }),
    ]),
    OrganizationMembershipRole: table([
      link('mr-owner', M.owner, { roleId: OWNER_ROLE }),
      link('mr-dentist', M.dentist, { roleId: DENTIST_ROLE }),
      link('mr-core-actor', M.coreActor, { roleId: CORE_ADMIN_ROLE }),
      link('mr-core-peer', M.corePeer, { roleId: CORE_ADMIN_ROLE }),
      ...(secondOwner ? [link('mr-dentist-owner', M.dentist, { roleId: OWNER_ROLE })] : []),
    ]),
    Role: table([
      { id: OWNER_ROLE, organizationId: CLINIC, code: 'OWNER', name: 'Propietario', description: null, deletedAt: null },
      { id: DENTIST_ROLE, organizationId: CLINIC, code: 'DENTIST', name: 'Odontólogo', description: null, deletedAt: null },
      { id: CORE_ADMIN_ROLE, organizationId: ADMIN_ORG, code: 'ADMIN', name: 'Admin', description: null, deletedAt: null },
    ]),
    Permission: table([
      { id: ASSIGN_PERMISSION, code: 'users:roles:assign:organization' },
      { id: USERS_UPDATE_PERMISSION, code: 'users:update' },
    ]),
    RolePermission: table([
      { id: 'rp-1', roleId: OWNER_ROLE, permissionId: ASSIGN_PERMISSION },
      { id: 'rp-2', roleId: CORE_ADMIN_ROLE, permissionId: USERS_UPDATE_PERMISSION },
    ]),
    AuthSession: table([
      { id: 's-dentist-1', userId: DENTIST, revokedAt: null },
      { id: 's-dentist-2', userId: DENTIST, revokedAt: null },
      { id: 's-actor', userId: CORE_ACTOR, revokedAt: null },
    ]),
    AuditLog: table([]),
  } };
  const locks = [];
  const tx = { orm, execute: async () => { locks.push('lock'); } };
  const prisma = { orm, transaction: async (work) => work(tx) };
  const users = new PrismaUserRepository(prisma, { hash: async (value) => `hash:${value}` });
  const permissions = {
    checked: [],
    async hasPermission(principal, code) {
      this.checked.push(code);
      return actorPermissions.includes(code);
    },
  };
  const useCase = new ChangeMembershipStatusUseCase(users, new PrismaMembershipStatusRepository(prisma), permissions);
  const run = (action, targetUserId, organizationId = CLINIC, reason = null) =>
    useCase.execute({ action, targetUserId, organizationId, reason, actor }, client);
  const row = (name, id) => orm.core[name].rows.find((item) => item.id === id);
  return { orm, locks, users, permissions, run, row };
}

async function rejectsWith(promise, status, code) {
  await assert.rejects(promise, (error) => {
    assert.ok(error instanceof HttpException, String(error));
    assert.equal(error.getStatus(), status);
    assert.equal(error.getResponse().code, code);
    return true;
  });
}

/** Sesiones de login/refresh sobre la misma tabla que revoca el cambio de estado. */
function authFlows(orm, users) {
  const sessions = {
    async create(input) {
      return orm.core.AuthSession.create({ ...input, lastUsedAt: null, revokedAt: null, createdAt: new Date() });
    },
    async findById(id) {
      const found = orm.core.AuthSession.rows.find((item) => item.id === id);
      return found ? { ...found } : null;
    },
    async rotate(id, expectedHash, nextHash, usedAt) {
      const found = orm.core.AuthSession.rows.find((item) => item.id === id);
      if (!found || found.revokedAt || found.refreshTokenHash !== expectedHash) return false;
      Object.assign(found, { refreshTokenHash: nextHash, lastUsedAt: usedAt });
      return true;
    },
    async revoke(id, revokedAt) {
      const found = orm.core.AuthSession.rows.find((item) => item.id === id);
      if (found && !found.revokedAt) found.revokedAt = revokedAt;
    },
    async revokeAllForUser() { return 0; },
  };
  const hasher = { async verify(plain, hashed) { return hashed === `hash:${plain}`; }, async hash(v) { return `hash:${v}`; } };
  const policy = { canAccessDentistry: async () => true };
  const issuer = new AuthSessionIssuer({ sign: async () => 'access-token' });
  return {
    login: new LoginUseCase(users, hasher, policy, sessions, issuer, { record: async () => {} }),
    refresh: new RefreshSessionUseCase(sessions, users, policy, issuer),
  };
}

const credentials = { email: 'dentist@clinic.test', password: 'Secreto123' };

test('suspender: SUSPENDED, revoca todas las sesiones del afectado (no las del actor) y audita', async () => {
  const { run, row, locks, orm } = harness();
  const result = await run('suspend', DENTIST, CLINIC, 'Licencia');

  assert.equal(result.status, 'SUSPENDED');
  assert.equal(result.changed, true);
  assert.equal(result.revokedSessions, 2);
  assert.equal(row('OrganizationMembership', M.dentist).status, 'SUSPENDED');
  assert.equal(row('OrganizationMembership', M.dentist).deletedAt, null);
  assert.ok(row('AuthSession', 's-dentist-1').revokedAt instanceof Date);
  assert.equal(row('AuthSession', 's-actor').revokedAt, null);
  assert.equal(locks.length, 1);

  const [audit] = orm.core.AuditLog.rows;
  assert.equal(audit.action, 'MEMBERSHIP_SUSPENDED');
  assert.equal(audit.resource, 'OrganizationMembership');
  assert.equal(audit.resourceId, M.dentist);
  assert.equal(audit.organizationId, CLINIC);
  assert.equal(audit.userId, CORE_ACTOR);
  assert.equal(audit.actorMembershipId, M.coreActor);
  assert.equal(audit.ipAddress, client.ipAddress);
  assert.deepEqual(audit.metadata, {
    schemaVersion: 1,
    targetUserId: DENTIST,
    previousStatus: 'ACTIVE',
    status: 'SUSPENDED',
    reason: 'Licencia',
    revokedSessions: 2,
  });

  // Repetirlo no escribe nada.
  const again = await run('suspend', DENTIST);
  assert.equal(again.changed, false);
  assert.equal(orm.core.AuditLog.rows.length, 1);
});

test('una membresía suspendida no puede hacer login ni refresh; al reactivarla vuelve a entrar', async () => {
  const { run, orm, users } = harness();
  const { login, refresh } = authFlows(orm, users);

  const before = await login.execute(credentials, TOKEN_AUDIENCES.core, client);
  const second = await login.execute(credentials, TOKEN_AUDIENCES.dentistry, client);
  await run('suspend', DENTIST);

  await assert.rejects(login.execute(credentials, TOKEN_AUDIENCES.core, client), UnauthorizedException);
  await assert.rejects(login.execute(credentials, TOKEN_AUDIENCES.dentistry, client), UnauthorizedException);
  await assert.rejects(refresh.execute(before.refresh_token, TOKEN_AUDIENCES.core), UnauthorizedException);

  // Aunque una sesión no se hubiera revocado, el refresh relee la membresía y la rechaza.
  const sessionId = second.refresh_token.split('.')[0];
  orm.core.AuthSession.rows.find((item) => item.id === sessionId).revokedAt = null;
  await assert.rejects(refresh.execute(second.refresh_token, TOKEN_AUDIENCES.dentistry), UnauthorizedException);
  assert.equal(await users.findAuthRecordByUserId(DENTIST), null);

  const reactivated = await run('reactivate', DENTIST);
  assert.equal(reactivated.status, 'ACTIVE');
  assert.equal(reactivated.revokedSessions, 0);
  assert.equal(orm.core.AuditLog.rows.at(-1).action, 'MEMBERSHIP_REACTIVATED');
  const after = await login.execute(credentials, TOKEN_AUDIENCES.core, client);
  assert.ok(after.refresh_token);
});

test('reactivar: no si ya tiene otra membresía activa, ni desde INVITED; ACTIVE es idempotente', async () => {
  const { run, orm } = harness();
  await run('suspend', DENTIST);
  orm.core.OrganizationMembership.rows.push(membership(M.dentistOther, DENTIST, OTHER_CLINIC));
  await rejectsWith(run('reactivate', DENTIST), 409, 'USER_HAS_ACTIVE_MEMBERSHIP');

  await rejectsWith(run('reactivate', INVITED), 409, 'MEMBERSHIP_STATUS_CONFLICT');
  await rejectsWith(run('suspend', INVITED), 409, 'MEMBERSHIP_STATUS_CONFLICT');
  const unchanged = await run('reactivate', OWNER);
  assert.equal(unchanged.changed, false);
});

test('dar de baja: borrado lógico de la membresía y sus vínculos, sesiones revocadas, usuario intacto', async () => {
  const { run, row, orm, users } = harness();
  const result = await run('remove', DENTIST);

  assert.ok(result.deletedAt instanceof Date);
  assert.ok(row('OrganizationMembership', M.dentist).deletedAt instanceof Date);
  assert.ok(row('OrganizationMembershipBranch', 'mb-dentist').deletedAt instanceof Date);
  assert.ok(row('OrganizationMembershipRole', 'mr-dentist').deletedAt instanceof Date);
  assert.equal(row('User', DENTIST).deletedAt, null);
  assert.equal(orm.core.User.rows.length, 5);
  assert.equal(result.revokedSessions, 2);

  const audit = orm.core.AuditLog.rows.at(-1);
  assert.equal(audit.action, 'MEMBERSHIP_REMOVED');
  assert.equal(audit.metadata.removedBranchLinks, 1);
  assert.equal(audit.metadata.removedRoleLinks, 1);
  assert.equal(audit.metadata.revokedSessions, 2);

  // Ya no pertenece: cualquier otro cambio es 404 y no puede iniciar sesión.
  await rejectsWith(run('reactivate', DENTIST), 404, 'MEMBERSHIP_NOT_FOUND');
  assert.equal(await users.findAuthRecord('dentist@clinic.test'), null);

  // Una baja de una membresía suspendida o invitada también se permite.
  await run('remove', INVITED);
});

test('no deja sin propietario a la organización, ni suspendiendo ni dando de baja', async () => {
  const solo = harness();
  await rejectsWith(solo.run('suspend', OWNER), 409, 'LAST_ORGANIZATION_OWNER');
  await rejectsWith(solo.run('remove', OWNER), 409, 'LAST_ORGANIZATION_OWNER');
  assert.equal(solo.row('OrganizationMembership', M.owner).status, 'ACTIVE');
  assert.equal(solo.orm.core.AuditLog.rows.length, 0);

  // Con otro propietario activo sí se puede.
  const shared = harness({ secondOwner: true });
  await shared.run('suspend', OWNER);
  // Y entonces el que queda ya no puede irse.
  await rejectsWith(shared.run('remove', DENTIST), 409, 'LAST_ORGANIZATION_OWNER');
});

test('no sobre sí mismo; un administrador de Core solo con roles:update y sin dejar Core sin administradores', async () => {
  const { run } = harness();
  await rejectsWith(run('suspend', CORE_ACTOR.toUpperCase(), ADMIN_ORG), 403, 'MEMBERSHIP_CHANGE_SELF');

  const limited = harness({ actorPermissions: ['users:update'] });
  await rejectsWith(limited.run('suspend', CORE_PEER, ADMIN_ORG), 403, 'MEMBERSHIP_CHANGE_FORBIDDEN');
  assert.deepEqual(limited.permissions.checked, ['roles:update']);
  // Para otras organizaciones no se exige.
  await limited.run('suspend', DENTIST);
  assert.equal(limited.permissions.checked.length, 1);

  const full = harness();
  await full.run('suspend', CORE_PEER, ADMIN_ORG);
  assert.equal(full.row('OrganizationMembership', M.corePeer).status, 'SUSPENDED');
});

test('la organización administradora conserva al menos un administrador con users:update', async () => {
  const { run, row } = harness();
  // El actor deja de contar (p. ej. ya suspendido por otro): el par sería el último.
  row('OrganizationMembership', M.coreActor).status = 'SUSPENDED';
  await rejectsWith(run('remove', CORE_PEER, ADMIN_ORG), 409, 'LAST_ORGANIZATION_OWNER');
});

test('usuario o membresía inexistente: 404 MEMBERSHIP_NOT_FOUND', async () => {
  const { run } = harness();
  await rejectsWith(run('suspend', '00000000-0000-4000-8000-0000000000aa'), 404, 'MEMBERSHIP_NOT_FOUND');
  await rejectsWith(run('suspend', DENTIST, OTHER_CLINIC), 404, 'MEMBERSHIP_NOT_FOUND');
});

test('las rutas exigen users:update y los DTO validan ids, recortan el motivo y rechazan campos extra', async () => {
  for (const handler of ['suspendMembership', 'reactivateMembership', 'removeMembership']) {
    assert.equal(Reflect.getMetadata(CORE_ACCESS_KEY, UserController.prototype[handler]), 'users:update');
  }
  const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
  const body = { type: 'body', metatype: MembershipStatusChangeDto };
  assert.equal((await pipe.transform({ reason: '  Baja voluntaria  ' }, body)).reason, 'Baja voluntaria');
  assert.equal((await pipe.transform({ reason: '   ' }, body)).reason, undefined);
  assert.equal((await pipe.transform({}, body)).reason, undefined);
  await assert.rejects(pipe.transform({ reason: 'x'.repeat(501) }, body));
  await assert.rejects(pipe.transform({ status: 'ACTIVE' }, body));

  const params = { type: 'param', metatype: MembershipStatusParamsDto };
  await pipe.transform({ userId: DENTIST, organizationId: CLINIC }, params);
  await assert.rejects(pipe.transform({ userId: 'x', organizationId: CLINIC }, params));
});
