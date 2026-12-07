import 'reflect-metadata';
import test from 'node:test';
import assert from 'node:assert/strict';
import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { CoreAccessGuard } from '../dist/modules/auth/presentation/http/guards/core-access.guard.js';
import { UserController } from '../dist/modules/user/presentation/http/user.controller.js';

// HAG-145: los rechazos del guard de Core llevan un código y, si falta, el permiso.

const ADMIN_ORG = '00000000-0000-4000-8000-00000000a000';
const user = (organizationId) => ({ sub: 'u', membershipId: 'm', organizationId, branchIds: [], permissions: [] });
const context = (principal, handler = UserController.prototype.listUsers) => ({
  getHandler: () => handler,
  getClass: () => UserController,
  switchToHttp: () => ({ getRequest: () => ({ user: principal }) }),
});
const guard = (granted) => new CoreAccessGuard(new Reflector(), { hasPermission: async () => granted });

async function forbiddenWith(promise, expected) {
  await assert.rejects(promise, (error) => {
    assert.ok(error instanceof ForbiddenException);
    assert.deepEqual(error.getResponse(), { statusCode: 403, ...expected });
    return true;
  });
}

test('sin el permiso: 403 PERMISSION_DENIED con el código del permiso', async () => {
  process.env.CORE_ADMIN_ORGANIZATION_ID = ADMIN_ORG;
  await forbiddenWith(guard(false).canActivate(context(user(ADMIN_ORG))), {
    code: 'PERMISSION_DENIED',
    permission: 'users:read',
    message: 'No tienes el permiso users:read.',
  });
  assert.equal(await guard(true).canActivate(context(user(ADMIN_ORG))), true);
});

test('fuera de la organización administradora: 403 CORE_ACCESS_DENIED', async () => {
  process.env.CORE_ADMIN_ORGANIZATION_ID = ADMIN_ORG;
  await forbiddenWith(guard(true).canActivate(context(user('otra'))), {
    code: 'CORE_ACCESS_DENIED',
    message: 'Tu cuenta no pertenece a la organización administradora de Core.',
  });
});

test('sin configuración o sin permiso declarado: 403 CORE_ACCESS_NOT_CONFIGURED', async () => {
  delete process.env.CORE_ADMIN_ORGANIZATION_ID;
  await assert.rejects(guard(true).canActivate(context(user(ADMIN_ORG))), (error) =>
    error.getResponse().code === 'CORE_ACCESS_NOT_CONFIGURED');

  process.env.CORE_ADMIN_ORGANIZATION_ID = ADMIN_ORG;
  await assert.rejects(guard(true).canActivate(context(user(ADMIN_ORG), function sinPermiso() {})), (error) =>
    error.getResponse().code === 'CORE_ACCESS_NOT_CONFIGURED');
});
