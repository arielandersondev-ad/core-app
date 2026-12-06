import test from 'node:test';
import assert from 'node:assert/strict';
import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { LoginUseCase } from '../dist/modules/auth/application/use-case/login.use-case.js';
import { LogoutUseCase } from '../dist/modules/auth/application/use-case/logout.use-case.js';
import { RefreshSessionUseCase } from '../dist/modules/auth/application/use-case/refresh-session.use-case.js';
import { AuthSessionIssuer } from '../dist/modules/auth/application/services/auth-session-issuer.js';
import { TOKEN_AUDIENCES } from '../dist/modules/auth/application/contracts/token-audience.js';
import { AUTH_AUDIT_ACTIONS } from '../dist/modules/auth/application/ports/auth-audit.log.js';
import { emailFingerprint } from '../dist/modules/auth/application/services/auth-audit-events.js';
import { toAuditLogEntry } from '../dist/modules/auth/infrastructure/persistence/auth-audit.mapper.js';
import { PrismaAuthSessionRepository } from '../dist/modules/auth/infrastructure/persistence/prisma-auth-session.repository.js';
import { PrismaAuthAuditLog } from '../dist/modules/auth/infrastructure/persistence/prisma-auth-audit.log.js';
import { parseRefreshToken } from '../dist/modules/auth/application/services/refresh-token.js';

const USER_ID = '00000000-0000-0000-0000-0000000000a1';
const MEMBERSHIP_ID = '00000000-0000-0000-0000-0000000000a2';
const ORG_ID = '00000000-0000-0000-0000-0000000000a3';
const BRANCH_A = '00000000-0000-0000-0000-0000000000b1';
const BRANCH_B = '00000000-0000-0000-0000-0000000000b2';
const PASSWORD = 'Secreta123';
const EMAIL = 'ana@example.com';
const client = { ipAddress: '10.0.0.7', userAgent: 'audit-test' };
let seq = 0;

function authRecord(overrides = {}) {
  return {
    user: { id: USER_ID, email: EMAIL, firstName: 'Ana', lastName: 'Pérez' },
    membershipId: MEMBERSHIP_ID,
    organizationId: ORG_ID,
    branchIds: [BRANCH_A, BRANCH_B],
    permissions: ['dentistry:patients:read', 'dentistry:branches:switch'],
    passwordHash: `hash:${PASSWORD}`,
    passwordChangedAt: null,
    ...overrides,
  };
}

/** Sesiones en memoria que registran el evento de auditoría recibido en cada operación. */
class AuditingSessions {
  rows = new Map();
  audits = [];
  async create(input) {
    seq += 1;
    const id = `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}`;
    const row = { id, ...input, lastUsedAt: null, revokedAt: null, createdAt: new Date() };
    this.rows.set(id, row);
    return { ...row };
  }
  async findById(id) {
    const row = this.rows.get(id);
    return row ? { ...row } : null;
  }
  async rotate(id, expectedHash, nextHash, usedAt, audit) {
    const row = this.rows.get(id);
    if (!row || row.revokedAt || row.refreshTokenHash !== expectedHash) return false;
    row.refreshTokenHash = nextHash;
    row.lastUsedAt = usedAt;
    if (audit) this.audits.push(audit);
    return true;
  }
  async revoke(id, revokedAt, audit) {
    const row = this.rows.get(id);
    if (row && !row.revokedAt) {
      row.revokedAt = revokedAt;
      if (audit) this.audits.push(audit);
    }
  }
  async revokeAllForUser(userId, revokedAt, audit) {
    let count = 0;
    for (const row of this.rows.values()) {
      if (row.userId === userId && !row.revokedAt) {
        row.revokedAt = revokedAt;
        count += 1;
      }
    }
    if (audit) this.audits.push({ ...audit, revokedSessions: count });
    return count;
  }
}

class FakeUsers {
  constructor(record) { this.record = record; }
  async findAuthRecord(email) { return this.record && email === this.record.user.email ? this.record : null; }
  async findAuthRecordByUserId(userId) { return this.record && userId === this.record.user.id ? this.record : null; }
  async registerFailedLogin() {}
  async clearFailedLogins() {}
}

const hasher = {
  async hash(value) { return `hash:${value}`; },
  async verify(plain, hashed) { return hashed === `hash:${plain}`; },
};
const tokenIssuer = { async sign() { return 'access-token'; } };

function setup({ record = authRecord(), dentistryAllowed = true, audit } = {}) {
  const sessions = new AuditingSessions();
  const users = new FakeUsers(record);
  const recorded = [];
  const auditLog = audit ?? { async record(event) { recorded.push(event); } };
  const policy = { canAccessDentistry: async () => dentistryAllowed };
  const issuer = new AuthSessionIssuer(tokenIssuer);
  const errors = [];
  const login = new LoginUseCase(users, hasher, policy, sessions, issuer, auditLog);
  login.logger = { error: (...args) => errors.push(args) };
  return {
    sessions,
    recorded,
    errors,
    login,
    refresh: new RefreshSessionUseCase(sessions, users, policy, issuer),
    logout: new LogoutUseCase(sessions),
  };
}

test('el login correcto audita AUTH_LOGIN_SUCCEEDED con actor, sesión, cliente y sucursal activa', async () => {
  const { login, recorded } = setup();
  const result = await login.execute(
    { email: EMAIL, password: PASSWORD, preferredBranchId: BRANCH_B, preferredBranchUserId: USER_ID },
    TOKEN_AUDIENCES.dentistry,
    client,
  );
  assert.equal(recorded.length, 1);
  const [event] = recorded;
  assert.equal(event.action, AUTH_AUDIT_ACTIONS.loginSucceeded);
  assert.equal(event.userId, USER_ID);
  assert.equal(event.organizationId, ORG_ID);
  assert.equal(event.actorMembershipId, MEMBERSHIP_ID);
  assert.equal(event.branchId, BRANCH_B);
  assert.equal(event.resource, 'AuthSession');
  assert.equal(event.resourceId, parseRefreshToken(result.refresh_token).sessionId);
  assert.deepEqual(event.client, client);
  assert.equal(event.audience, TOKEN_AUDIENCES.dentistry);
});

test('HAG-119: la sucursal auditada es la del token, también cuando la preferencia no aplica', async () => {
  const signed = [];
  const issuer = new AuthSessionIssuer({ async sign(principal) { signed.push(principal); return 'access-token'; } });
  const recorded = [];
  const policy = { canAccessDentistry: async () => true };
  const login = new LoginUseCase(new FakeUsers(authRecord()), hasher, policy, new AuditingSessions(), issuer, {
    async record(event) { recorded.push(event); },
  });
  for (const preferredBranchUserId of [USER_ID, '00000000-0000-4000-8000-0000000000ff']) {
    await login.execute(
      { email: EMAIL, password: PASSWORD, preferredBranchId: BRANCH_B, preferredBranchUserId },
      TOKEN_AUDIENCES.dentistry,
      client,
    );
    assert.deepEqual(signed.at(-1).branchIds, [recorded.at(-1).branchId]);
  }
  assert.notEqual(recorded[0].branchId, recorded[1].branchId);
});

test('el login a Core no registra sucursal activa', async () => {
  const { login, recorded } = setup();
  await login.execute({ email: EMAIL, password: PASSWORD }, TOKEN_AUDIENCES.core, client);
  assert.equal(recorded[0].branchId, null);
  assert.equal(recorded[0].audience, TOKEN_AUDIENCES.core);
});

test('un login fallido no revela si la cuenta existe ni guarda el correo o la contraseña', async () => {
  const { login, recorded } = setup();
  await assert.rejects(
    login.execute({ email: EMAIL, password: 'incorrecta' }, TOKEN_AUDIENCES.core, client),
    UnauthorizedException,
  );
  await assert.rejects(
    login.execute({ email: 'nadie@example.com', password: 'incorrecta' }, TOKEN_AUDIENCES.core, client),
    UnauthorizedException,
  );
  assert.equal(recorded.length, 2);
  const [existing, unknown] = recorded;
  for (const event of recorded) {
    assert.equal(event.action, AUTH_AUDIT_ACTIONS.loginFailed);
    assert.equal(event.userId, null);
    assert.equal(event.organizationId, null);
    assert.equal(event.actorMembershipId, null);
    assert.equal(event.resourceId, null);
    assert.equal(event.metadata.reason, 'INVALID_CREDENTIALS');
    const serialized = JSON.stringify(event);
    assert.ok(!serialized.includes('incorrecta'), 'no guarda la contraseña');
    assert.ok(!serialized.includes('@example.com'), 'no guarda el correo en claro');
  }
  // Mismas claves en ambos casos: el registro no distingue "no existe" de "contraseña incorrecta".
  assert.deepEqual(Object.keys(existing).sort(), Object.keys(unknown).sort());
  assert.deepEqual(Object.keys(existing.metadata).sort(), Object.keys(unknown.metadata).sort());
  assert.equal(existing.metadata.emailFingerprint, emailFingerprint(EMAIL));
  assert.equal(emailFingerprint(' ANA@Example.com '), emailFingerprint(EMAIL));
});

test('con contraseña válida pero sin acceso a Dentistry se identifica al usuario', async () => {
  const { login, recorded } = setup({ dentistryAllowed: false });
  await assert.rejects(
    login.execute({ email: EMAIL, password: PASSWORD }, TOKEN_AUDIENCES.dentistry, client),
    ForbiddenException,
  );
  assert.equal(recorded.length, 1);
  assert.equal(recorded[0].action, AUTH_AUDIT_ACTIONS.loginFailed);
  assert.equal(recorded[0].metadata.reason, 'VERTICAL_ACCESS_DENIED');
  assert.equal(recorded[0].userId, USER_ID);
  assert.equal(recorded[0].organizationId, ORG_ID);
});

test('un fallo del escritor de auditoría no rompe el login y queda en el log', async () => {
  const failing = { async record() { throw new Error('auditoría caída'); } };
  const { login, errors } = setup({ audit: failing });

  const result = await login.execute({ email: EMAIL, password: PASSWORD }, TOKEN_AUDIENCES.core, client);
  assert.equal(result.access_token, 'access-token');

  // El rechazo sigue siendo el mismo 401 genérico, no el error de auditoría.
  await assert.rejects(
    login.execute({ email: EMAIL, password: 'incorrecta' }, TOKEN_AUDIENCES.core, client),
    (error) => error instanceof UnauthorizedException && error.message === 'Credenciales inválidas',
  );
  assert.equal(errors.length, 2);
  assert.match(errors[0][0], /AUTH_LOGIN_SUCCEEDED: auditoría caída/);
  assert.match(errors[1][0], /AUTH_LOGIN_FAILED/);
});

test('logout audita AUTH_LOGGED_OUT una sola vez y no audita tokens ajenos', async () => {
  const { login, logout, sessions } = setup();
  const result = await login.execute({ email: EMAIL, password: PASSWORD }, TOKEN_AUDIENCES.core, client);
  const sessionId = parseRefreshToken(result.refresh_token).sessionId;

  await logout.execute(`${sessionId}.otro-secreto`, new Date(), client);
  assert.equal(sessions.audits.length, 0);

  await logout.execute(result.refresh_token, new Date(), client);
  await logout.execute(result.refresh_token, new Date(), client);
  assert.equal(sessions.audits.length, 1);
  const [event] = sessions.audits;
  assert.equal(event.action, AUTH_AUDIT_ACTIONS.loggedOut);
  assert.equal(event.userId, USER_ID);
  assert.equal(event.resource, 'AuthSession');
  assert.equal(event.resourceId, sessionId);
  assert.deepEqual(event.client, client);
});

test('logout-all audita AUTH_LOGGED_OUT_ALL con el actor y las sesiones revocadas', async () => {
  const { login, logout, sessions } = setup();
  const first = await login.execute({ email: EMAIL, password: PASSWORD }, TOKEN_AUDIENCES.core, client);
  await login.execute({ email: EMAIL, password: PASSWORD }, TOKEN_AUDIENCES.dentistry, client);
  const sessionId = parseRefreshToken(first.refresh_token).sessionId;

  await logout.executeForUser(
    { userId: USER_ID, organizationId: ORG_ID, membershipId: MEMBERSHIP_ID, sessionId },
    new Date(),
    client,
  );
  assert.equal(sessions.audits.length, 1);
  const [event] = sessions.audits;
  assert.equal(event.action, AUTH_AUDIT_ACTIONS.loggedOutAll);
  assert.equal(event.userId, USER_ID);
  assert.equal(event.organizationId, ORG_ID);
  assert.equal(event.actorMembershipId, MEMBERSHIP_ID);
  assert.equal(event.resourceId, sessionId);
  assert.equal(event.revokedSessions, 2);
});

test('el cambio de sucursal audita AUTH_BRANCH_SWITCHED con la rotación; el refresh normal y el cambio rechazado no', async () => {
  const { login, refresh, sessions } = setup();
  const result = await login.execute({ email: EMAIL, password: PASSWORD }, TOKEN_AUDIENCES.dentistry, client);
  const sessionId = parseRefreshToken(result.refresh_token).sessionId;

  const renewed = await refresh.execute(result.refresh_token, TOKEN_AUDIENCES.dentistry, new Date(), {
    branchId: BRANCH_B,
    strict: false,
  });
  assert.equal(sessions.audits.length, 0, 'un refresh ordinario no se audita');

  await assert.rejects(
    refresh.execute(renewed.refresh_token, TOKEN_AUDIENCES.dentistry, new Date(), {
      branchId: '00000000-0000-0000-0000-0000000000ff',
      strict: true,
    }, client),
    ForbiddenException,
  );
  assert.equal(sessions.audits.length, 0, 'un cambio rechazado no se audita ni rota');

  await refresh.execute(renewed.refresh_token, TOKEN_AUDIENCES.dentistry, new Date(), {
    branchId: BRANCH_B,
    strict: true,
  }, client);
  assert.equal(sessions.audits.length, 1);
  const [event] = sessions.audits;
  assert.equal(event.action, AUTH_AUDIT_ACTIONS.branchSwitched);
  assert.equal(event.userId, USER_ID);
  assert.equal(event.organizationId, ORG_ID);
  assert.equal(event.actorMembershipId, MEMBERSHIP_ID);
  assert.equal(event.branchId, BRANCH_B);
  assert.equal(event.resourceId, sessionId);
  assert.equal(event.audience, TOKEN_AUDIENCES.dentistry);
  assert.equal(event.metadata.firstBranchId, BRANCH_A);
  assert.deepEqual(event.client, client);
});

test('el mapper lleva cliente, audiencia y versión del payload a la fila de AuditLog', () => {
  const entry = toAuditLogEntry(
    {
      action: AUTH_AUDIT_ACTIONS.loggedOutAll,
      userId: USER_ID,
      organizationId: ORG_ID,
      actorMembershipId: MEMBERSHIP_ID,
      branchId: null,
      resource: 'AuthSession',
      resourceId: 's-1',
      client,
      audience: null,
      metadata: { reason: 'x' },
    },
    { revokedSessions: 3 },
  );
  assert.equal(entry.action, 'AUTH_LOGGED_OUT_ALL');
  assert.equal(entry.userId, USER_ID);
  assert.equal(entry.branchId, undefined);
  assert.equal(entry.ipAddress, client.ipAddress);
  assert.equal(entry.userAgent, client.userAgent);
  assert.deepEqual(entry.metadata, { schemaVersion: 1, audience: null, reason: 'x', revokedSessions: 3 });
});

/** Prisma falso: la transacción comparte el mismo almacén y registra las filas de AuditLog. */
function fakePrisma() {
  const sessions = new Map();
  const auditRows = [];
  let transactions = 0;
  const authSession = {
    where(filter) {
      return {
        async updateAndCount(changes) {
          let count = 0;
          for (const row of sessions.values()) {
            if (Object.entries(filter).every(([key, value]) => row[key] === value)) {
              Object.assign(row, changes);
              count += 1;
            }
          }
          return count;
        },
      };
    },
  };
  const orm = { core: { AuthSession: authSession, AuditLog: { async create(row) { auditRows.push(row); return row; } } } };
  return {
    sessions,
    auditRows,
    get transactions() { return transactions; },
    service: {
      orm,
      async transaction(work) {
        transactions += 1;
        return await work({ orm });
      },
    },
  };
}

const auditEvent = (action) => ({
  action,
  userId: USER_ID,
  organizationId: null,
  actorMembershipId: null,
  branchId: null,
  resource: 'AuthSession',
  resourceId: 's-1',
  client,
  audience: null,
});

test('el repositorio escribe la auditoría del logout en la transacción y solo si revocó', async () => {
  const prisma = fakePrisma();
  prisma.sessions.set('s-1', { id: 's-1', userId: USER_ID, revokedAt: null });
  const repo = new PrismaAuthSessionRepository(prisma.service);

  await repo.revoke('s-1', new Date(), auditEvent(AUTH_AUDIT_ACTIONS.loggedOut));
  await repo.revoke('s-1', new Date(), auditEvent(AUTH_AUDIT_ACTIONS.loggedOut));
  assert.equal(prisma.transactions, 2);
  assert.equal(prisma.auditRows.length, 1);
  assert.equal(prisma.auditRows[0].action, 'AUTH_LOGGED_OUT');
  assert.equal(prisma.auditRows[0].ipAddress, client.ipAddress);

  // Sin evento (refresh vencido o reutilizado) no hay transacción ni auditoría.
  prisma.sessions.set('s-2', { id: 's-2', userId: USER_ID, revokedAt: null });
  await repo.revoke('s-2', new Date());
  assert.equal(prisma.transactions, 2);
  assert.equal(prisma.auditRows.length, 1);
});

test('el repositorio audita logout-all con el número de sesiones revocadas', async () => {
  const prisma = fakePrisma();
  prisma.sessions.set('s-1', { id: 's-1', userId: USER_ID, revokedAt: null });
  prisma.sessions.set('s-2', { id: 's-2', userId: USER_ID, revokedAt: null });
  const repo = new PrismaAuthSessionRepository(prisma.service);

  const count = await repo.revokeAllForUser(USER_ID, new Date(), auditEvent(AUTH_AUDIT_ACTIONS.loggedOutAll));
  assert.equal(count, 2);
  assert.equal(prisma.auditRows.length, 1);
  assert.equal(prisma.auditRows[0].metadata.revokedSessions, 2);
});

test('el repositorio audita el cambio de sucursal solo si la rotación ocurrió', async () => {
  const prisma = fakePrisma();
  prisma.sessions.set('s-1', { id: 's-1', userId: USER_ID, refreshTokenHash: 'h1', revokedAt: null });
  const repo = new PrismaAuthSessionRepository(prisma.service);
  const event = { ...auditEvent(AUTH_AUDIT_ACTIONS.branchSwitched), branchId: BRANCH_B };

  assert.equal(await repo.rotate('s-1', 'otro-hash', 'h2', new Date(), event), false);
  assert.equal(prisma.auditRows.length, 0);
  assert.equal(await repo.rotate('s-1', 'h1', 'h2', new Date(), event), true);
  assert.equal(prisma.auditRows.length, 1);
  assert.equal(prisma.auditRows[0].branchId, BRANCH_B);
});

test('el escritor de login guarda el evento en AuditLog', async () => {
  const prisma = fakePrisma();
  await new PrismaAuthAuditLog(prisma.service).record({
    ...auditEvent(AUTH_AUDIT_ACTIONS.loginFailed),
    userId: null,
    resource: 'User',
    resourceId: null,
    metadata: { reason: 'INVALID_CREDENTIALS', emailFingerprint: emailFingerprint(EMAIL) },
  });
  assert.equal(prisma.auditRows.length, 1);
  assert.equal(prisma.auditRows[0].userId, undefined);
  assert.equal(prisma.auditRows[0].metadata.reason, 'INVALID_CREDENTIALS');
});
