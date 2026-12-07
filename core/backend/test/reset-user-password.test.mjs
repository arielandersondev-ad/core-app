import test from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException, ForbiddenException, HttpException, ValidationPipe } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ResetUserPasswordUseCase } from '../dist/modules/user/application/use-case/reset-user-password.use-case.js';
import { UserController } from '../dist/modules/user/presentation/http/user.controller.js';
import { ResetUserPasswordDto, UserIdParamsDto } from '../dist/modules/user/presentation/dto/reset-user-password.dto.js';
import { CoreAccessGuard } from '../dist/modules/auth/presentation/http/guards/core-access.guard.js';
import { CORE_ACCESS_KEY } from '../dist/modules/auth/presentation/http/decorators/require-core-access.decorator.js';

// HAG-122: restablecer la contraseña de otra persona desde Core.

const ADMIN_ORG = '00000000-0000-4000-8000-00000000a000';
const CLINIC = '00000000-0000-4000-8000-00000000c001';
const ACTOR_ID = '00000000-0000-4000-8000-0000000000a1';
const ACTOR_MEMBERSHIP = '00000000-0000-4000-8000-0000000000b1';
const PATIENT_USER = '00000000-0000-4000-8000-0000000000a2';
const OTHER_ADMIN = '00000000-0000-4000-8000-0000000000a3';
const NO_CREDENTIAL = '00000000-0000-4000-8000-0000000000a4';
const client = { ipAddress: '10.0.0.7', userAgent: 'core-test' };

process.env.CORE_ADMIN_ORGANIZATION_ID = ADMIN_ORG;

const actor = {
  sub: ACTOR_ID,
  sessionId: '00000000-0000-4000-8000-0000000000d1',
  membershipId: ACTOR_MEMBERSHIP,
  organizationId: ADMIN_ORG,
  branchIds: [],
  permissions: [],
};

function harness({ actorPermissions = ['users:password:reset', 'roles:update'] } = {}) {
  const users = {
    rows: new Map([
      [PATIENT_USER, { user: { id: PATIENT_USER, email: 'lucia.gomez@example.com' }, organizationIds: [CLINIC] }],
      [OTHER_ADMIN, { user: { id: OTHER_ADMIN, email: 'soporte@example.com' }, organizationIds: [ADMIN_ORG] }],
      [NO_CREDENTIAL, { user: { id: NO_CREDENTIAL, email: 'sin.credencial@example.com' }, organizationIds: [CLINIC] }],
    ]),
    async findUserWithOrganizations(userId) {
      return this.rows.get(userId) ?? null;
    },
  };
  const hasher = { async hash(value) { return `hash:${value}`; } };
  const changes = {
    calls: [],
    sessions: [
      { userId: PATIENT_USER, revokedAt: null },
      { userId: PATIENT_USER, revokedAt: null },
      { userId: ACTOR_ID, revokedAt: null },
    ],
    async replacePassword(change) {
      if (change.userId === NO_CREDENTIAL) return null;
      let revokedSessions = 0;
      for (const session of this.sessions) {
        if (session.userId === change.userId && !session.revokedAt) {
          session.revokedAt = change.changedAt;
          revokedSessions += 1;
        }
      }
      this.calls.push(change);
      return { revokedSessions, session: null };
    },
  };
  const permissions = {
    checked: [],
    async hasPermission(principal, code) {
      this.checked.push({ principal: principal.sub, code });
      return actorPermissions.includes(code);
    },
  };
  return {
    users,
    changes,
    permissions,
    useCase: new ResetUserPasswordUseCase(users, hasher, changes, permissions),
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

test('éxito: hash nuevo, sesiones del afectado revocadas, la del actor intacta y auditoría', async () => {
  const { useCase, changes } = harness();
  const now = new Date('2026-12-06T12:00:00Z');
  await useCase.execute({ targetUserId: PATIENT_USER, newPassword: 'Temporal123', actor }, client, now);

  assert.equal(changes.calls.length, 1);
  const [change] = changes.calls;
  assert.equal(change.userId, PATIENT_USER);
  assert.equal(change.passwordHash, 'hash:Temporal123');
  assert.equal(change.changedAt, now);
  assert.equal(change.newSession, undefined);
  assert.equal(change.expectedPasswordHash, undefined);
  assert.deepEqual(change.audit, {
    action: 'PASSWORD_RESET',
    userId: ACTOR_ID,
    organizationId: ADMIN_ORG,
    actorMembershipId: ACTOR_MEMBERSHIP,
    branchId: null,
    client,
    metadata: { method: 'ADMIN', targetUserId: PATIENT_USER },
  });
  assert.ok(!JSON.stringify(change.audit).includes('Temporal123'));
  assert.deepEqual(changes.sessions.map((session) => Boolean(session.revokedAt)), [true, true, false]);
});

test('sobre sí mismo: 403 PASSWORD_RESET_SELF sin tocar nada', async () => {
  const { useCase, changes } = harness();
  await rejectsWith(
    useCase.execute({ targetUserId: ACTOR_ID.toUpperCase(), newPassword: 'Temporal123', actor }, client),
    403,
    'PASSWORD_RESET_SELF',
  );
  assert.equal(changes.calls.length, 0);
});

test('usuario inexistente, borrado o sin credencial: 404 genérico', async () => {
  const { useCase } = harness();
  await rejectsWith(
    useCase.execute({ targetUserId: '00000000-0000-4000-8000-0000000000ff', newPassword: 'Temporal123', actor }, client),
    404,
    'USER_NOT_FOUND',
  );
  await rejectsWith(
    useCase.execute({ targetUserId: NO_CREDENTIAL, newPassword: 'Temporal123', actor }, client),
    404,
    'USER_NOT_FOUND',
  );
});

test('un administrador de Core solo se restablece con roles:update', async () => {
  const limited = harness({ actorPermissions: ['users:password:reset'] });
  await rejectsWith(
    limited.useCase.execute({ targetUserId: OTHER_ADMIN, newPassword: 'Temporal123', actor }, client),
    403,
    'PASSWORD_RESET_FORBIDDEN',
  );
  assert.deepEqual(limited.permissions.checked, [{ principal: ACTOR_ID, code: 'roles:update' }]);
  assert.equal(limited.changes.calls.length, 0);

  // Para usuarios de otras organizaciones no se exige.
  await limited.useCase.execute({ targetUserId: PATIENT_USER, newPassword: 'Temporal123', actor }, client);
  assert.equal(limited.permissions.checked.length, 1);

  const full = harness();
  await full.useCase.execute({ targetUserId: OTHER_ADMIN, newPassword: 'Temporal123', actor }, client);
  assert.equal(full.changes.calls.length, 1);
});

test('política: 400 PASSWORD_POLICY con las reglas, incluida la del correo del afectado', async () => {
  const { useCase, changes } = harness();
  await assert.rejects(
    useCase.execute({ targetUserId: PATIENT_USER, newPassword: 'Lucia.Gomez1', actor }, client),
    (error) => {
      assert.ok(error instanceof BadRequestException);
      assert.equal(error.getResponse().code, 'PASSWORD_POLICY');
      assert.deepEqual(error.getResponse().rules, ['CONTAINS_EMAIL']);
      return true;
    },
  );
  await assert.rejects(
    useCase.execute({ targetUserId: PATIENT_USER, newPassword: 'corta', actor }, client),
    (error) => {
      assert.deepEqual(error.getResponse().rules, ['MIN_LENGTH', 'UPPERCASE', 'DIGIT']);
      return true;
    },
  );
  assert.equal(changes.calls.length, 0);
});

test('la ruta exige users:password:reset y el guard de Core la rechaza sin el permiso', async () => {
  const handler = UserController.prototype.resetPassword;
  assert.equal(Reflect.getMetadata(CORE_ACCESS_KEY, handler), 'users:password:reset');

  const context = {
    getHandler: () => handler,
    getClass: () => UserController,
    switchToHttp: () => ({ getRequest: () => ({ user: actor }) }),
  };
  const denied = new CoreAccessGuard(new Reflector(), { hasPermission: async () => false });
  await assert.rejects(denied.canActivate(context), ForbiddenException);
  const asked = [];
  const allowed = new CoreAccessGuard(new Reflector(), {
    hasPermission: async (_principal, code) => { asked.push(code); return true; },
  });
  assert.equal(await allowed.canActivate(context), true);
  assert.deepEqual(asked, ['users:password:reset']);
});

test('los DTO validan el userId y rechazan campos extra', async () => {
  const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
  const body = { type: 'body', metatype: ResetUserPasswordDto };
  const params = { type: 'param', metatype: UserIdParamsDto };
  assert.equal((await pipe.transform({ newPassword: 'Temporal123' }, body)).newPassword, 'Temporal123');
  await assert.rejects(pipe.transform({ newPassword: 'Temporal123', currentPassword: 'x' }, body), BadRequestException);
  await assert.rejects(pipe.transform({ newPassword: 123 }, body), BadRequestException);
  await assert.rejects(pipe.transform({ userId: 'no-uuid' }, params), BadRequestException);
  assert.equal((await pipe.transform({ userId: PATIENT_USER }, params)).userId, PATIENT_USER);
});
