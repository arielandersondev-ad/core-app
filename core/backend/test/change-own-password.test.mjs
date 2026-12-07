import test from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException, HttpException, UnauthorizedException, ValidationPipe } from '@nestjs/common';
import { ChangeOwnPasswordUseCase } from '../dist/modules/auth/application/use-case/change-own-password.use-case.js';
import { RefreshSessionUseCase } from '../dist/modules/auth/application/use-case/refresh-session.use-case.js';
import { AuthSessionIssuer } from '../dist/modules/auth/application/services/auth-session-issuer.js';
import { lastUsedBranch } from '../dist/modules/auth/application/services/active-branch.js';
import { TOKEN_AUDIENCES } from '../dist/modules/auth/application/contracts/token-audience.js';
import { PrismaPasswordChangeRepository } from '../dist/modules/auth/infrastructure/persistence/prisma-password-change.repository.js';
import { DentistryChangePasswordDto } from '../dist/modules/auth/presentation/dto/change-own-password.dto.js';
import {
  formatRefreshToken,
  generateRefreshSecret,
  hashRefreshSecret,
  parseRefreshToken,
} from '../dist/modules/auth/application/services/refresh-token.js';

// HAG-121: cambio de contraseña propio desde Dentistry (POST /auth/dentistry/password).

const USER_ID = '00000000-0000-4000-8000-000000000001';
const MEMBERSHIP_ID = '00000000-0000-4000-8000-000000000002';
const ORG_ID = '00000000-0000-4000-8000-000000000003';
const CREDENTIAL_ID = '00000000-0000-4000-8000-000000000004';
const NORTE = '00000000-0000-4000-8000-0000000000b1';
const SUR = '00000000-0000-4000-8000-0000000000b2';
const DENTISTRY = TOKEN_AUDIENCES.dentistry;
const client = { ipAddress: '10.0.0.9', userAgent: 'test-agent' };
let sessionSeq = 0;

const hasher = {
  async hash(value) { return `hash:${value}`; },
  async verify(plain, hashed) { return hashed === `hash:${plain}`; },
};

const tokenIssuer = {
  signed: [],
  async sign(principal, audience) {
    this.signed.push({ principal, audience });
    return `access-token-${this.signed.length}`;
  },
};

class FakeSessions {
  rows = new Map();
  revokedAll = [];
  add(createdAt, overrides = {}) {
    sessionSeq += 1;
    const id = `00000000-0000-4000-8000-${String(sessionSeq).padStart(12, '0')}`;
    const secret = generateRefreshSecret();
    this.rows.set(id, {
      id,
      userId: USER_ID,
      refreshTokenHash: hashRefreshSecret(secret),
      expiresAt: new Date(createdAt.getTime() + 3_600_000),
      lastUsedAt: null,
      revokedAt: null,
      createdAt,
      ...overrides,
    });
    return formatRefreshToken(id, secret);
  }
  async findById(id) {
    const row = this.rows.get(id);
    return row ? { ...row } : null;
  }
  async rotate(id, expectedHash, nextHash, usedAt) {
    const row = this.rows.get(id);
    if (!row || row.revokedAt || row.refreshTokenHash !== expectedHash) return false;
    row.refreshTokenHash = nextHash;
    row.lastUsedAt = usedAt;
    return true;
  }
  async revoke(id, revokedAt) {
    const row = this.rows.get(id);
    if (row && !row.revokedAt) row.revokedAt = revokedAt;
  }
  async revokeAllForUser(userId, revokedAt) {
    this.revokedAll.push(userId);
    let count = 0;
    for (const row of this.rows.values()) {
      if (row.userId === userId && !row.revokedAt) {
        row.revokedAt = revokedAt;
        count += 1;
      }
    }
    return count;
  }
}

class FakeUsers {
  record = {
    user: { id: USER_ID, email: 'ana.perez@example.com', firstName: 'Ana', lastName: 'Pérez' },
    membershipId: MEMBERSHIP_ID,
    organizationId: ORG_ID,
    branchIds: [NORTE, SUR],
    permissions: ['dentistry:branches:switch', 'dentistry:patients:read'],
    passwordHash: 'hash:Actual123',
    passwordChangedAt: null,
    lockedUntil: null,
  };
  failedAttempts = 0;
  cleared = 0;
  async findAuthRecordByUserId(userId) {
    return userId === this.record.user.id ? { ...this.record } : null;
  }
  async registerFailedLogin(_userId, policy) {
    this.failedAttempts += 1;
    if (this.failedAttempts >= policy.maxAttempts) {
      this.failedAttempts = 0;
      this.record.lockedUntil = new Date(policy.now.getTime() + policy.lockDurationMs);
      return true;
    }
    return false;
  }
  async clearFailedLogins() {
    this.cleared += 1;
    this.failedAttempts = 0;
    this.record.lockedUntil = null;
  }
}

/** Doble de la transacción: aplica lo mismo que PrismaPasswordChangeRepository. */
class FakePasswordChanges {
  audits = [];
  constructor(users, sessions) {
    this.users = users;
    this.sessions = sessions;
  }
  async replacePassword(change) {
    const record = this.users.record;
    if (change.expectedPasswordHash && record.passwordHash !== change.expectedPasswordHash) return null;
    record.passwordHash = change.passwordHash;
    record.passwordChangedAt = change.changedAt;
    record.lockedUntil = null;
    this.users.failedAttempts = 0;
    const revokedSessions = await this.sessions.revokeAllForUser(change.userId, change.changedAt);
    let session = null;
    if (change.newSession) {
      sessionSeq += 1;
      const id = `00000000-0000-4000-8000-${String(sessionSeq).padStart(12, '0')}`;
      session = { id, ...change.newSession, lastUsedAt: null, revokedAt: null, createdAt: change.changedAt };
      this.sessions.rows.set(id, session);
    }
    this.audits.push({ ...change.audit, metadata: { schemaVersion: 1, ...change.audit.metadata, revokedSessions } });
    return { revokedSessions, session: session && { ...session } };
  }
}

function setup({ dentistryAllowed = true } = {}) {
  const sessions = new FakeSessions();
  const users = new FakeUsers();
  const changes = new FakePasswordChanges(users, sessions);
  const policy = { canAccessDentistry: async () => dentistryAllowed };
  const issuer = new AuthSessionIssuer(tokenIssuer);
  return {
    sessions,
    users,
    changes,
    useCase: new ChangeOwnPasswordUseCase(sessions, users, hasher, policy, issuer, changes),
    refresh: new RefreshSessionUseCase(sessions, users, policy, issuer),
  };
}

function input(refreshToken, overrides = {}) {
  return {
    refreshToken,
    currentPassword: 'Actual123',
    newPassword: 'Nueva4567',
    branchPreference: null,
    ...overrides,
  };
}

async function rejectsWith(promise, status, code) {
  await assert.rejects(promise, (error) => {
    assert.ok(error instanceof HttpException);
    assert.equal(error.getStatus(), status);
    assert.equal(error.getResponse().code, code);
    return true;
  });
}

test('éxito: hash nuevo, todas las sesiones revocadas, sesión nueva válida y auditoría', async () => {
  const { useCase, refresh, sessions, users, changes } = setup();
  const t0 = new Date(Date.now() - 60_000);
  const current = sessions.add(t0);
  const other = sessions.add(t0);
  const now = new Date();

  const result = await useCase.execute(input(current), DENTISTRY, client, now);

  assert.equal(users.record.passwordHash, 'hash:Nueva4567');
  assert.equal(users.record.passwordChangedAt, now);
  assert.equal(result.token_type, 'Bearer');
  assert.ok(result.refresh_expires_in > 0);
  const newSessionId = parseRefreshToken(result.refresh_token).sessionId;
  for (const token of [current, other]) {
    assert.ok(sessions.rows.get(parseRefreshToken(token).sessionId).revokedAt);
  }
  assert.equal(sessions.rows.get(newSessionId).revokedAt, null);
  assert.equal(sessions.rows.get(newSessionId).createdAt.getTime(), now.getTime());
  assert.equal(sessions.rows.get(newSessionId).ipAddress, '10.0.0.9');

  assert.deepEqual(changes.audits, [{
    action: 'PASSWORD_CHANGED',
    userId: USER_ID,
    organizationId: ORG_ID,
    actorMembershipId: MEMBERSHIP_ID,
    branchId: NORTE,
    client,
    metadata: { schemaVersion: 1, method: 'SELF', audience: 'dentistry-api', revokedSessions: 2 },
  }]);
  assert.ok(!JSON.stringify(changes.audits).includes('Nueva4567'));

  // La sesión nueva sobrevive a la comparación estricta con passwordChangedAt (mismo milisegundo).
  const renewed = await refresh.execute(result.refresh_token, DENTISTRY, now);
  assert.ok(renewed.access_token);
  // Las anteriores ya no renuevan.
  await assert.rejects(refresh.execute(other, DENTISTRY, now), UnauthorizedException);
});

test('conserva la sucursal activa con la preferencia del mismo usuario', async () => {
  const { useCase, sessions } = setup();
  const token = sessions.add(new Date(Date.now() - 1_000));
  await useCase.execute(input(token, { branchPreference: lastUsedBranch(SUR, USER_ID) }), DENTISTRY, client);
  assert.deepEqual(tokenIssuer.signed.at(-1).principal.branchIds, [SUR]);
  assert.equal(tokenIssuer.signed.at(-1).audience, DENTISTRY);

  // La preferencia de otro usuario del navegador se ignora.
  const { useCase: second, sessions: s2 } = setup();
  const token2 = s2.add(new Date(Date.now() - 1_000));
  await second.execute(input(token2, { branchPreference: lastUsedBranch(SUR, MEMBERSHIP_ID) }), DENTISTRY, client);
  assert.deepEqual(tokenIssuer.signed.at(-1).principal.branchIds, [NORTE]);
});

test('contraseña actual incorrecta: 401 INVALID_CURRENT_PASSWORD y cuenta en el contador del login', async () => {
  const { useCase, sessions, users, changes } = setup();
  const token = sessions.add(new Date(Date.now() - 1_000));
  await rejectsWith(
    useCase.execute(input(token, { currentPassword: 'Mala1234' }), DENTISTRY, client),
    401,
    'INVALID_CURRENT_PASSWORD',
  );
  assert.equal(users.failedAttempts, 1);
  assert.equal(users.record.passwordHash, 'hash:Actual123');
  assert.equal(changes.audits.length, 0);
  // La sesión sigue viva: un fallo aislado no la revoca.
  assert.equal(sessions.rows.get(parseRefreshToken(token).sessionId).revokedAt, null);
});

test('el quinto fallo bloquea la cuenta (423) y revoca todas las sesiones', async () => {
  const { useCase, sessions, users } = setup();
  const token = sessions.add(new Date(Date.now() - 1_000));
  const other = sessions.add(new Date(Date.now() - 1_000));
  for (let attempt = 1; attempt < 5; attempt += 1) {
    await rejectsWith(
      useCase.execute(input(token, { currentPassword: 'Mala1234' }), DENTISTRY, client),
      401,
      'INVALID_CURRENT_PASSWORD',
    );
  }
  await assert.rejects(
    useCase.execute(input(token, { currentPassword: 'Mala1234' }), DENTISTRY, client),
    (error) => {
      assert.equal(error.getStatus(), 423);
      assert.deepEqual(error.getResponse(), { statusCode: 423, code: 'ACCOUNT_LOCKED', message: 'Inténtalo más tarde.' });
      return true;
    },
  );
  assert.ok(users.record.lockedUntil);
  assert.deepEqual(sessions.revokedAll, [USER_ID]);
  for (const t of [token, other]) assert.ok(sessions.rows.get(parseRefreshToken(t).sessionId).revokedAt);
  // Con la sesión revocada, el siguiente intento ya no llega a la contraseña.
  await rejectsWith(useCase.execute(input(token), DENTISTRY, client), 401, 'INVALID_SESSION');
});

test('cuenta bloqueada: 423 sin verificar la contraseña ni tocar el contador', async () => {
  const { useCase, sessions, users } = setup();
  users.record.lockedUntil = new Date(Date.now() + 60_000);
  const token = sessions.add(new Date(Date.now() - 1_000));
  await rejectsWith(useCase.execute(input(token), DENTISTRY, client), 423, 'ACCOUNT_LOCKED');
  assert.equal(users.failedAttempts, 0);
  assert.equal(users.record.passwordHash, 'hash:Actual123');
  // Un bloqueo vencido ya no impide el cambio.
  users.record.lockedUntil = new Date(Date.now() - 1);
  await useCase.execute(input(token), DENTISTRY, client);
});

test('refresh token inválido, revocado, rotado, vencido o anterior al último cambio: 401 INVALID_SESSION sin revocar', async () => {
  const { useCase, sessions, users } = setup();
  const now = new Date();
  await rejectsWith(useCase.execute(input('no-es-un-token'), DENTISTRY, client, now), 401, 'INVALID_SESSION');
  await rejectsWith(
    useCase.execute(input(formatRefreshToken(USER_ID, generateRefreshSecret())), DENTISTRY, client, now),
    401,
    'INVALID_SESSION',
  );

  const revoked = sessions.add(new Date(now.getTime() - 1_000), { revokedAt: new Date(now.getTime() - 500) });
  await rejectsWith(useCase.execute(input(revoked), DENTISTRY, client, now), 401, 'INVALID_SESSION');

  // Token ya rotado: no se trata como reutilización, la sesión no se revoca.
  const live = sessions.add(new Date(now.getTime() - 1_000));
  const { sessionId } = parseRefreshToken(live);
  const stale = formatRefreshToken(sessionId, generateRefreshSecret());
  await rejectsWith(useCase.execute(input(stale), DENTISTRY, client, now), 401, 'INVALID_SESSION');
  assert.equal(sessions.rows.get(sessionId).revokedAt, null);

  const expired = sessions.add(new Date(now.getTime() - 7_200_000), { expiresAt: new Date(now.getTime() - 1) });
  await rejectsWith(useCase.execute(input(expired), DENTISTRY, client, now), 401, 'INVALID_SESSION');
  assert.equal(sessions.rows.get(parseRefreshToken(expired).sessionId).revokedAt, null);

  users.record.passwordChangedAt = new Date(now.getTime() - 500);
  await rejectsWith(useCase.execute(input(live), DENTISTRY, client, now), 401, 'INVALID_SESSION');
  assert.equal(users.record.passwordHash, 'hash:Actual123');
});

test('política: 400 PASSWORD_POLICY, incluida una nueva igual a la actual, sin cambiar nada', async () => {
  const { useCase, sessions, users, changes } = setup();
  const token = sessions.add(new Date(Date.now() - 1_000));
  await assert.rejects(useCase.execute(input(token, { newPassword: 'Actual123' }), DENTISTRY, client), (error) => {
    assert.ok(error instanceof BadRequestException);
    assert.equal(error.getResponse().code, 'PASSWORD_POLICY');
    assert.deepEqual(error.getResponse().rules, ['SAME_AS_CURRENT']);
    return true;
  });
  await assert.rejects(
    useCase.execute(input(token, { newPassword: `Ana.Perez1${'ñ'.repeat(40)}` }), DENTISTRY, client),
    (error) => {
      assert.deepEqual(error.getResponse().rules, ['MAX_BYTES', 'CONTAINS_EMAIL']);
      return true;
    },
  );
  assert.equal(users.record.passwordHash, 'hash:Actual123');
  assert.equal(changes.audits.length, 0);
  assert.equal(sessions.rows.get(parseRefreshToken(token).sessionId).revokedAt, null);
});

test('sin acceso a Dentistry: 403 antes de comprobar la contraseña', async () => {
  const { useCase, sessions, users } = setup({ dentistryAllowed: false });
  const token = sessions.add(new Date(Date.now() - 1_000));
  await rejectsWith(
    useCase.execute(input(token, { currentPassword: 'Mala1234' }), DENTISTRY, client),
    403,
    'VERTICAL_ACCESS_DENIED',
  );
  assert.equal(users.failedAttempts, 0);
});

test('un cambio concurrente que ya reemplazó el hash responde 401 INVALID_SESSION', async () => {
  const { useCase, sessions, changes } = setup();
  const token = sessions.add(new Date(Date.now() - 1_000));
  changes.replacePassword = async () => null;
  await rejectsWith(useCase.execute(input(token), DENTISTRY, client), 401, 'INVALID_SESSION');
});

test('el DTO rechaza campos extra y valida el refresh token y las preferencias', async () => {
  const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
  const meta = { type: 'body', metatype: DentistryChangePasswordDto };
  const valid = {
    refresh_token: 'x.y',
    currentPassword: 'Actual123',
    newPassword: 'Nueva4567',
    preferredBranchId: NORTE,
    preferredBranchUserId: USER_ID,
  };
  const parsed = await pipe.transform(valid, meta);
  assert.equal(parsed.newPassword, 'Nueva4567');

  for (const body of [
    { ...valid, userId: USER_ID },
    { ...valid, refresh_token: 'x'.repeat(129) },
    { ...valid, currentPassword: '' },
    { ...valid, newPassword: 42 },
    { ...valid, preferredBranchId: 'no-uuid' },
  ]) {
    await assert.rejects(pipe.transform(body, meta), BadRequestException);
  }
});

test('el repositorio Prisma aplica todo en una transacción y audita sin secretos', async () => {
  const tables = {
    UserCredential: [{ id: CREDENTIAL_ID, userId: USER_ID, passwordHash: 'hash:Actual123', deletedAt: null, failedAttempts: 3, lockedUntil: new Date() }],
    AuthSession: [
      { id: 's1', userId: USER_ID, revokedAt: null },
      { id: 's2', userId: USER_ID, revokedAt: new Date(0) },
      { id: 's3', userId: 'otro', revokedAt: null },
    ],
    AuditLog: [],
  };
  const matches = (row, filter) => Object.entries(filter).every(([key, value]) => row[key] === value);
  const model = (rows) => ({
    where: (filter) => ({
      first: async () => rows.find((row) => matches(row, filter)) ?? null,
      updateAndCount: async (patch) => {
        const hits = rows.filter((row) => matches(row, filter));
        for (const row of hits) Object.assign(row, patch);
        return hits.length;
      },
    }),
    create: async (data) => {
      const row = { id: `new-${rows.length + 1}`, ...data };
      rows.push(row);
      return row;
    },
  });
  let transactions = 0;
  const tx = { orm: { core: Object.fromEntries(Object.entries(tables).map(([name, rows]) => [name, model(rows)])) } };
  const prisma = { transaction: async (fn) => { transactions += 1; return fn(tx); } };
  const repo = new PrismaPasswordChangeRepository(prisma);
  const changedAt = new Date('2026-12-06T10:00:00.000Z');

  const stale = await repo.replacePassword({
    userId: USER_ID, passwordHash: 'hash:X', expectedPasswordHash: 'hash:Otra', changedAt,
    audit: { action: 'PASSWORD_CHANGED', userId: USER_ID, organizationId: ORG_ID, actorMembershipId: MEMBERSHIP_ID, branchId: null, client, metadata: {} },
  });
  assert.equal(stale, null);
  assert.equal(tables.AuditLog.length, 0);

  const result = await repo.replacePassword({
    userId: USER_ID,
    passwordHash: 'hash:Nueva4567',
    expectedPasswordHash: 'hash:Actual123',
    changedAt,
    newSession: { userId: USER_ID, refreshTokenHash: 'h', ipAddress: null, userAgent: null, expiresAt: new Date('2026-12-06T22:00:00Z') },
    audit: { action: 'PASSWORD_CHANGED', userId: USER_ID, organizationId: ORG_ID, actorMembershipId: MEMBERSHIP_ID, branchId: NORTE, client, metadata: { method: 'SELF', audience: 'dentistry' } },
  });

  assert.equal(transactions, 2);
  assert.equal(result.revokedSessions, 1);
  assert.equal(result.session.createdAt, changedAt);
  assert.deepEqual(
    { ...tables.UserCredential[0], deletedAt: undefined },
    { id: CREDENTIAL_ID, userId: USER_ID, passwordHash: 'hash:Nueva4567', deletedAt: undefined, failedAttempts: 0, lockedUntil: null, passwordChangedAt: changedAt },
  );
  assert.equal(tables.AuthSession.find((row) => row.id === 's1').revokedAt, changedAt);
  assert.equal(tables.AuthSession.find((row) => row.id === 's3').revokedAt, null);
  assert.equal(tables.AuditLog.length, 1);
  const audit = tables.AuditLog[0];
  assert.equal(audit.action, 'PASSWORD_CHANGED');
  assert.equal(audit.resource, 'UserCredential');
  assert.equal(audit.resourceId, CREDENTIAL_ID);
  assert.equal(audit.userId, USER_ID);
  assert.equal(audit.actorMembershipId, MEMBERSHIP_ID);
  assert.equal(audit.ipAddress, '10.0.0.9');
  assert.equal(audit.userAgent, 'test-agent');
  assert.deepEqual(audit.metadata, { schemaVersion: 1, method: 'SELF', audience: 'dentistry', revokedSessions: 1 });
  assert.ok(!JSON.stringify(tables.AuditLog).includes('hash:'));
});
