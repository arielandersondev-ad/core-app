import test from 'node:test';
import assert from 'node:assert/strict';
import { HttpException, ValidationPipe } from '@nestjs/common';
import { ChangeBranchStatusUseCase } from '../dist/modules/organization/application/use-case/change-branch-status.use-case.js';
import { PrismaBranchRepository } from '../dist/modules/organization/infrastructure/prisma-branch.repository.js';
import { PrismaBranchWriter } from '../dist/modules/organization/infrastructure/prisma-branch.writer.js';
import { BranchController } from '../dist/modules/organization/presentation/http/branch.controller.js';
import {
  BranchIdParamsDto,
  BranchStatusChangeDto,
} from '../dist/modules/organization/presentation/dto/branch-status.dto.js';
import { CORE_ACCESS_KEY } from '../dist/modules/auth/presentation/http/decorators/require-core-access.decorator.js';

// HAG-142: desactivar y reactivar una sucursal desde Core.

const CLINIC = '00000000-0000-4000-8000-00000000c001';
const DELETED_ORG = '00000000-0000-4000-8000-00000000c002';
const CENTRO = '00000000-0000-4000-8000-0000000000d1';
const NORTE = '00000000-0000-4000-8000-0000000000d2';
const SUR = '00000000-0000-4000-8000-0000000000d3';
const BORRADA = '00000000-0000-4000-8000-0000000000d4';
const HUERFANA = '00000000-0000-4000-8000-0000000000d5';
const actor = { userId: '00000000-0000-4000-8000-0000000000a1', membershipId: '00000000-0000-4000-8000-0000000000b1' };
const client = { ipAddress: '10.0.0.9', userAgent: 'core-test' };
const now = new Date();
const past = new Date(now.getTime() - 86_400_000);
const future = new Date(now.getTime() + 86_400_000);

function table(rows, events, name) {
  const matches = (row, filter) => Object.entries(filter).every(([key, value]) => row[key] === value);
  return {
    rows,
    first: async (filter) => rows.find((row) => matches(row, filter)) ?? null,
    where: (filter) => ({
      all: async () => {
        events.push(`read:${name}`);
        return rows.filter((row) => matches(row, filter)).map((row) => ({ ...row }));
      },
      update: async (patch) => {
        for (const row of rows) if (matches(row, filter)) Object.assign(row, patch);
      },
    }),
    create: async (data) => {
      const row = { id: `audit-${rows.length + 1}`, ...data };
      rows.push(row);
      return row;
    },
  };
}

const branch = (id, status, extra = {}) => ({
  id, organizationId: CLINIC, name: id, status, deletedAt: null, ...extra,
});

function harness({ branchLimit = null, branches } = {}) {
  const events = [];
  const orm = { core: {
    Organization: table([
      { id: CLINIC, status: 'ACTIVE', deletedAt: null },
      { id: DELETED_ORG, status: 'ACTIVE', deletedAt: past },
    ], events, 'Organization'),
    OrganizationPlanAssignment: table(branchLimit === null ? [] : [{
      organizationId: CLINIC, status: 'ACTIVE', startsAt: past, endsAt: future,
      entitlementsSnapshot: { schemaVersion: 1, limits: { branches: branchLimit } },
    }], events, 'OrganizationPlanAssignment'),
    Branch: table(branches ?? [
      branch(CENTRO, 'ACTIVE'),
      branch(NORTE, 'ACTIVE'),
      branch(SUR, 'INACTIVE'),
      branch(BORRADA, 'ACTIVE', { deletedAt: past }),
      branch(HUERFANA, 'ACTIVE', { organizationId: DELETED_ORG }),
    ], events, 'Branch'),
    AuditLog: table([], events, 'AuditLog'),
  } };
  const tx = { orm, execute: async () => { events.push('lock'); } };
  const prisma = { orm, transaction: async (work) => work(tx) };
  const useCase = new ChangeBranchStatusUseCase(new PrismaBranchRepository(prisma, new PrismaBranchWriter(prisma)));
  const run = (action, branchId, reason = null) => useCase.execute({ action, branchId, reason, actor }, client);
  return { orm, events, run };
}

const statusOf = (orm, id) => orm.core.Branch.rows.find((row) => row.id === id).status;

async function rejectsWith(promise, status, code) {
  await assert.rejects(promise, (error) => {
    assert.ok(error instanceof HttpException);
    assert.equal(error.getStatus(), status);
    assert.equal(error.getResponse().code, code);
    return true;
  });
}

test('desactiva con el bloqueo de la organización tomado antes de contar y lo audita', async () => {
  const { orm, events, run } = harness();
  const result = await run('deactivate', NORTE, 'Cierre temporal');

  assert.deepEqual(result, { branchId: NORTE, organizationId: CLINIC, status: 'INACTIVE', changed: true });
  assert.equal(statusOf(orm, NORTE), 'INACTIVE');
  assert.ok(events.indexOf('lock') < events.indexOf('read:Branch'));
  const [audit] = orm.core.AuditLog.rows;
  assert.equal(audit.action, 'BRANCH_DEACTIVATED');
  assert.equal(audit.resource, 'Branch');
  assert.equal(audit.resourceId, NORTE);
  assert.equal(audit.branchId, NORTE);
  assert.equal(audit.organizationId, CLINIC);
  assert.equal(audit.userId, actor.userId);
  assert.equal(audit.actorMembershipId, actor.membershipId);
  assert.equal(audit.ipAddress, client.ipAddress);
  assert.deepEqual(audit.metadata, {
    schemaVersion: 1, previousStatus: 'ACTIVE', status: 'INACTIVE', reason: 'Cierre temporal',
  });
});

test('no desactiva la última sucursal activa: 409 LAST_ACTIVE_BRANCH', async () => {
  const { orm, run } = harness();
  await run('deactivate', NORTE);
  await rejectsWith(run('deactivate', CENTRO), 409, 'LAST_ACTIVE_BRANCH');
  assert.equal(statusOf(orm, CENTRO), 'ACTIVE');
  assert.equal(orm.core.AuditLog.rows.length, 1);
});

test('reactiva y vuelve a comprobar el cupo de sucursales del plan', async () => {
  // Cupo 2 con dos activas: la tercera no se puede habilitar.
  const full = harness({ branchLimit: 2 });
  await rejectsWith(full.run('reactivate', SUR), 403, 'PLAN_LIMIT_REACHED');
  assert.equal(statusOf(full.orm, SUR), 'INACTIVE');
  assert.equal(full.orm.core.AuditLog.rows.length, 0);

  // Con hueco en el cupo, o sin límite, se reactiva y se audita.
  for (const branchLimit of [3, null]) {
    const { orm, run } = harness({ branchLimit });
    const result = await run('reactivate', SUR);
    assert.equal(result.status, 'ACTIVE');
    assert.equal(result.changed, true);
    assert.equal(statusOf(orm, SUR), 'ACTIVE');
    assert.equal(orm.core.AuditLog.rows[0].action, 'BRANCH_REACTIVATED');
  }

  // Desactivar libera el hueco para reactivar otra.
  const swap = harness({ branchLimit: 2 });
  await swap.run('deactivate', NORTE);
  await swap.run('reactivate', SUR);
  assert.equal(statusOf(swap.orm, SUR), 'ACTIVE');
});

test('pedir el estado que ya tiene no escribe nada', async () => {
  const { orm, run } = harness({ branchLimit: 1 });
  assert.equal((await run('deactivate', SUR)).changed, false);
  assert.equal((await run('reactivate', CENTRO)).changed, false);
  assert.equal(orm.core.AuditLog.rows.length, 0);
});

test('un estado desconocido no se pisa: 409 BRANCH_STATUS_CONFLICT', async () => {
  const { orm, run } = harness({ branches: [branch(CENTRO, 'ACTIVE'), branch(NORTE, 'PENDING')] });
  await rejectsWith(run('deactivate', NORTE), 409, 'BRANCH_STATUS_CONFLICT');
  await rejectsWith(run('reactivate', NORTE), 409, 'BRANCH_STATUS_CONFLICT');
  assert.equal(statusOf(orm, NORTE), 'PENDING');
});

test('sucursal inexistente, eliminada o de una organización eliminada: 404 BRANCH_NOT_FOUND', async () => {
  const { run } = harness();
  await rejectsWith(run('deactivate', '00000000-0000-4000-8000-0000000000ff'), 404, 'BRANCH_NOT_FOUND');
  await rejectsWith(run('deactivate', BORRADA), 404, 'BRANCH_NOT_FOUND');
  await rejectsWith(run('reactivate', HUERFANA), 404, 'BRANCH_NOT_FOUND');
});

test('las rutas exigen branches:update y los DTO validan el id y el motivo', async () => {
  for (const handler of ['deactivateBranch', 'reactivateBranch']) {
    assert.equal(Reflect.getMetadata(CORE_ACCESS_KEY, BranchController.prototype[handler]), 'branches:update');
  }

  const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
  const params = { type: 'param', metatype: BranchIdParamsDto };
  await pipe.transform({ branchId: CENTRO }, params);
  await assert.rejects(pipe.transform({ branchId: 'no-uuid' }, params), (error) => error.getStatus() === 400);

  const body = { type: 'body', metatype: BranchStatusChangeDto };
  assert.equal((await pipe.transform({ reason: '  ' }, body)).reason, undefined);
  assert.equal((await pipe.transform({ reason: ' Mudanza ' }, body)).reason, 'Mudanza');
  for (const bad of [{ reason: 'x'.repeat(501) }, { reason: 3 }, { status: 'ACTIVE' }]) {
    await assert.rejects(pipe.transform(bad, body), (error) => error.getStatus() === 400);
  }
});
