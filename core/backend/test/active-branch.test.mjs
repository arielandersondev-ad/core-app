import test from 'node:test';
import assert from 'node:assert/strict';
import { ForbiddenException } from '@nestjs/common';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { LoginUseCase } from '../dist/modules/auth/application/use-case/login.use-case.js';
import { RefreshSessionUseCase } from '../dist/modules/auth/application/use-case/refresh-session.use-case.js';
import { AuthSessionIssuer } from '../dist/modules/auth/application/services/auth-session-issuer.js';
import {
  BRANCH_SWITCH_PERMISSION,
  lastUsedBranch,
  selectActiveBranch,
} from '../dist/modules/auth/application/services/active-branch.js';
import { TOKEN_AUDIENCES } from '../dist/modules/auth/application/contracts/token-audience.js';
import { DevTokenExchangeUseCase } from '../dist/modules/dev-auth/dev-token-exchange.use-case.js';
import { SwitchBranchDto } from '../dist/modules/auth/presentation/dto/refresh-token.dto.js';
import { LoginDto } from '../dist/modules/auth/presentation/dto/login.dto.js';

// HAG-103: Dentistry trabaja con una sola sucursal activa y solo quien tiene
// `dentistry:branches:switch` puede elegir otra distinta de la primera asignada.

const USER_ID = '00000000-0000-0000-0000-000000000001';
const ORG_ID = '00000000-0000-0000-0000-000000000003';
const CENTRAL = '00000000-0000-4000-8000-0000000000b1';
const NORTE = '00000000-0000-4000-8000-0000000000b2';
const AJENA = '00000000-0000-4000-8000-0000000000b9';
let sessionSeq = 0;

function record({ owner = false, branchIds = [CENTRAL, NORTE] } = {}) {
  return {
    user: { id: USER_ID, email: 'ana@example.com', firstName: 'Ana', lastName: 'Pérez' },
    membershipId: '00000000-0000-0000-0000-000000000002',
    organizationId: ORG_ID,
    branchIds,
    permissions: owner
      ? ['users:read', 'dentistry:patients:read', BRANCH_SWITCH_PERMISSION]
      : ['users:read', 'dentistry:patients:read'],
    passwordHash: 'hash:secreto',
    passwordChangedAt: null,
  };
}

class FakeSessions {
  rows = new Map();
  async create(input) {
    sessionSeq += 1;
    const id = `00000000-0000-4000-8000-${String(sessionSeq).padStart(12, '0')}`;
    const row = { id, ...input, lastUsedAt: null, revokedAt: null, createdAt: new Date() };
    this.rows.set(id, row);
    return { ...row };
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
  async revokeAllForUser() { return 0; }
}

function setup(options) {
  const rec = record(options);
  const users = {
    async findAuthRecord(email) { return email === rec.user.email ? rec : null; },
    async findAuthRecordByUserId(id) { return id === rec.user.id ? rec : null; },
    async registerFailedLogin() {},
    async clearFailedLogins() {},
  };
  const hasher = {
    async hash(value) { return `hash:${value}`; },
    async verify(plain, hashed) { return hashed === `hash:${plain}`; },
  };
  const signed = [];
  const tokenIssuer = {
    async sign(principal, audience) {
      signed.push({ principal, audience });
      return `access-${signed.length}`;
    },
  };
  const sessions = new FakeSessions();
  const policy = { canAccessDentistry: async () => true };
  const issuer = new AuthSessionIssuer(tokenIssuer);
  return {
    signed,
    sessions,
    lastBranches: () => signed.at(-1).principal.branchIds,
    login: new LoginUseCase(users, hasher, policy, sessions, issuer, { record: async () => {} }),
    refresh: new RefreshSessionUseCase(sessions, users, policy, issuer),
    exchange: new DevTokenExchangeUseCase(users, policy, sessions, issuer),
  };
}

const credentials = { email: 'ana@example.com', password: 'secreto' };
// La preferencia del login solo vale para el usuario que la dejó en el navegador (HAG-116).
const prefer = (branchId, userId = USER_ID) => ({ ...credentials, preferredBranchId: branchId, preferredBranchUserId: userId });
const dentistry = TOKEN_AUDIENCES.dentistry;

async function forbiddenCode(promise) {
  try {
    await promise;
  } catch (error) {
    assert.ok(error instanceof ForbiddenException);
    return error.getResponse().code;
  }
  assert.fail('se esperaba un 403');
}

test('el token de Dentistry lleva una sola sucursal: la primera asignada', async () => {
  const { login, lastBranches } = setup();
  await login.execute(credentials, dentistry);
  assert.deepEqual(lastBranches(), [CENTRAL]);
});

test('el token de Core conserva todas las sucursales asignadas', async () => {
  const { login, lastBranches } = setup({ owner: true });
  await login.execute(prefer(NORTE), TOKEN_AUDIENCES.core);
  assert.deepEqual(lastBranches(), [CENTRAL, NORTE]);
});

test('sin sucursales asignadas el token de Dentistry no lleva ninguna', async () => {
  const { login, lastBranches } = setup({ branchIds: [] });
  await login.execute(credentials, dentistry);
  assert.deepEqual(lastBranches(), []);
});

test('con el permiso, el login entra a la última sucursal usada', async () => {
  const { login, lastBranches } = setup({ owner: true });
  await login.execute(prefer(NORTE), dentistry);
  assert.deepEqual(lastBranches(), [NORTE]);
});

test('una preferencia no asignada o sin permiso no bloquea el login: se usa la primera', async () => {
  const owner = setup({ owner: true });
  await owner.login.execute(prefer(AJENA), dentistry);
  assert.deepEqual(owner.lastBranches(), [CENTRAL]);

  const staff = setup();
  await staff.login.execute(prefer(NORTE), dentistry);
  assert.deepEqual(staff.lastBranches(), [CENTRAL]);
});

test('la preferencia de otro usuario (navegador compartido) se ignora en el login', async () => {
  const { login, lastBranches } = setup({ owner: true });
  await login.execute(prefer(NORTE, '00000000-0000-0000-0000-0000000000ff'), dentistry);
  assert.deepEqual(lastBranches(), [CENTRAL]);
  // Sin dueño declarado tampoco se aplica.
  await login.execute({ ...credentials, preferredBranchId: NORTE }, dentistry);
  assert.deepEqual(lastBranches(), [CENTRAL]);
});

test('el refresh conserva la sucursal elegida que manda el BFF', async () => {
  const { login, refresh, lastBranches } = setup({ owner: true });
  const first = await login.execute(prefer(NORTE), dentistry);
  await refresh.execute(first.refresh_token, dentistry, new Date(), { branchId: NORTE, strict: false });
  assert.deepEqual(lastBranches(), [NORTE]);
});

test('el refresh ignora la sucursal que dejó otro usuario en el navegador', async () => {
  const { login, refresh, lastBranches } = setup({ owner: true });
  const first = await login.execute(credentials, dentistry);
  await refresh.execute(first.refresh_token, dentistry, new Date(), lastUsedBranch(NORTE, '00000000-0000-0000-0000-0000000000ff'));
  assert.deepEqual(lastBranches(), [CENTRAL]);
  // El BFF de Dentistry siempre manda la sucursal con su dueño; sin él no hay preferencia.
  assert.equal(lastUsedBranch(NORTE, undefined), null);
  assert.deepEqual(lastUsedBranch(NORTE, USER_ID), { branchId: NORTE, strict: false, userId: USER_ID });
});

test('el cambio explícito emite un token con la sucursal pedida y rota la sesión', async () => {
  const { login, refresh, lastBranches } = setup({ owner: true });
  const first = await login.execute(credentials, dentistry);
  const switched = await refresh.execute(first.refresh_token, dentistry, new Date(), { branchId: NORTE, strict: true });
  assert.deepEqual(lastBranches(), [NORTE]);
  assert.notEqual(switched.refresh_token, first.refresh_token);
});

test('el cambio explícito rechaza sucursales no asignadas y usuarios sin permiso, sin rotar la sesión', async () => {
  const owner = setup({ owner: true });
  const ownerSession = await owner.login.execute(credentials, dentistry);
  assert.equal(
    await forbiddenCode(owner.refresh.execute(ownerSession.refresh_token, dentistry, new Date(), { branchId: AJENA, strict: true })),
    'BRANCH_NOT_ASSIGNED',
  );

  const staff = setup();
  const staffSession = await staff.login.execute(credentials, dentistry);
  assert.equal(
    await forbiddenCode(staff.refresh.execute(staffSession.refresh_token, dentistry, new Date(), { branchId: NORTE, strict: true })),
    'BRANCH_SWITCH_FORBIDDEN',
  );

  // El refresh token sigue sirviendo: el rechazo ocurre antes de la rotación.
  await owner.refresh.execute(ownerSession.refresh_token, dentistry);
  await staff.refresh.execute(staffSession.refresh_token, dentistry);
});

test('pedir la primera sucursal no exige el permiso', () => {
  assert.deepEqual(selectActiveBranch(record(), { branchId: CENTRAL, strict: true }), [CENTRAL]);
});

test('el canje de desarrollo también emite una sola sucursal', async () => {
  const { exchange, lastBranches } = setup({ owner: true });
  await exchange.exchange(USER_ID, new Date(), NORTE);
  assert.deepEqual(lastBranches(), [NORTE]);
  await exchange.exchange(USER_ID);
  assert.deepEqual(lastBranches(), [CENTRAL]);
});

test('los DTO validan la sucursal como UUID', async () => {
  const bad = plainToInstance(SwitchBranchDto, { refresh_token: 'x.y', branchId: 'no-uuid' });
  assert.ok((await validate(bad)).some((error) => error.property === 'branchId'));
  const missing = plainToInstance(SwitchBranchDto, { refresh_token: 'x.y' });
  assert.ok((await validate(missing)).some((error) => error.property === 'branchId'));
  const login = plainToInstance(LoginDto, { email: 'a@b.co', password: 'x', preferredBranchId: NORTE, preferredBranchUserId: '00000000-0000-4000-8000-000000000001' });
  assert.equal((await validate(login)).length, 0);
  const badOwner = plainToInstance(LoginDto, { email: 'a@b.co', password: 'x', preferredBranchUserId: 'no-uuid' });
  assert.ok((await validate(badOwner)).some((error) => error.property === 'preferredBranchUserId'));
});
