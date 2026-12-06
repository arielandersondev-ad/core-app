import test from 'node:test';
import assert from 'node:assert/strict';
import { HttpException, ValidationPipe } from '@nestjs/common';
import { CreateBranchUseCase } from '../dist/modules/organization/application/use-case/create-branch.use-case.js';
import { PrismaBranchRepository } from '../dist/modules/organization/infrastructure/prisma-branch.repository.js';
import { PrismaBranchWriter } from '../dist/modules/organization/infrastructure/prisma-branch.writer.js';
import { BranchController } from '../dist/modules/organization/presentation/http/branch.controller.js';
import { CreateBranchRequestDto } from '../dist/modules/organization/presentation/dto/create-branch-request.dto.js';
import { CORE_ACCESS_KEY } from '../dist/modules/auth/presentation/http/decorators/require-core-access.decorator.js';

// HAG-128: crear una sucursal real desde Core.

const CLINIC = '00000000-0000-4000-8000-00000000c001';
const INACTIVE = '00000000-0000-4000-8000-00000000c002';
const actor = { userId: '00000000-0000-4000-8000-0000000000a1', membershipId: '00000000-0000-4000-8000-0000000000b1' };
const now = new Date();
const past = new Date(now.getTime() - 86_400_000);
const future = new Date(now.getTime() + 86_400_000);

function table(rows) {
  const matches = (row, filter) => Object.entries(filter).every(([key, value]) => row[key] === value);
  return {
    rows,
    first: async (filter) => rows.find((row) => matches(row, filter)) ?? null,
    where: (filter) => ({
      all: async () => rows.filter((row) => matches(row, filter)),
      first: async () => rows.find((row) => matches(row, filter)) ?? null,
      aggregate: async () => ({ totalItems: rows.filter((row) => matches(row, filter)).length }),
    }),
    create: async (data) => {
      const row = {
        id: `00000000-0000-4000-8000-${String(rows.length + 1).padStart(12, '0')}`,
        code: null, email: null, phone: null, addressLine1: null, addressLine2: null, city: null,
        state: null, postalCode: null, latitude: null, longitude: null, status: 'ACTIVE',
        deletedAt: null, createdAt: now, updatedAt: now,
        ...data,
      };
      rows.push(row);
      return row;
    },
  };
}

function harness({ branchLimit = 2, existing = [], failInsertWith = null } = {}) {
  const events = [];
  const orm = { core: {
    Organization: table([
      { id: CLINIC, status: 'ACTIVE', deletedAt: null },
      { id: INACTIVE, status: 'INACTIVE', deletedAt: null },
    ]),
    OrganizationPlanAssignment: table(branchLimit === null ? [] : [{
      organizationId: CLINIC, status: 'ACTIVE', startsAt: past, endsAt: future,
      entitlementsSnapshot: { schemaVersion: 1, limits: { branches: branchLimit } },
    }]),
    Branch: table(existing.map((branch, index) => ({
      id: `existing-${index}`, organizationId: CLINIC, name: `Sede ${index}`, code: null,
      country: 'PE', timezone: 'America/Lima', status: 'ACTIVE', deletedAt: null, ...branch,
    }))),
    AuditLog: table([]),
  } };
  if (failInsertWith) {
    orm.core.Branch.create = async () => { throw failInsertWith; };
  }
  const originalAggregate = orm.core.Branch.where;
  orm.core.Branch.where = (filter) => {
    const query = originalAggregate(filter);
    return { ...query, aggregate: async (fn) => { events.push('count'); return query.aggregate(fn); } };
  };
  const tx = { orm, execute: async () => { events.push('lock'); } };
  const prisma = { orm, transaction: async (work) => work(tx) };
  const useCase = new CreateBranchUseCase(new PrismaBranchRepository(prisma, new PrismaBranchWriter(prisma)));
  return { orm, events, useCase };
}

const input = (overrides = {}) => ({
  organizationId: CLINIC,
  name: 'Sede Miraflores',
  country: 'PE',
  timezone: 'America/Lima',
  ...overrides,
});

async function rejectsWith(promise, status, code) {
  await assert.rejects(promise, (error) => {
    assert.ok(error instanceof HttpException);
    assert.equal(error.getStatus(), status);
    assert.equal(error.getResponse().code, code);
    return true;
  });
}

test('crea la sucursal con el código en mayúsculas, bloquea antes de contar y audita', async () => {
  const { orm, events, useCase } = harness();
  const branch = await useCase.execute(input({ code: ' sede-1 ' }), actor);

  assert.equal(branch.organizationId, CLINIC);
  assert.equal(branch.code, 'SEDE-1');
  assert.equal(branch.status, 'ACTIVE');
  assert.deepEqual(events, ['lock', 'count']);
  const [audit] = orm.core.AuditLog.rows;
  assert.equal(audit.action, 'BRANCH_CREATED');
  assert.equal(audit.resourceId, branch.id);
  assert.equal(audit.branchId, branch.id);
  assert.equal(audit.userId, actor.userId);
  assert.equal(audit.actorMembershipId, actor.membershipId);
  assert.deepEqual(audit.metadata, { schemaVersion: 1, name: 'Sede Miraflores', code: 'SEDE-1' });
});

test('cupo de sucursales agotado: 403 PLAN_LIMIT_REACHED sin insertar', async () => {
  const { orm, useCase } = harness({ branchLimit: 1, existing: [{}] });
  await rejectsWith(useCase.execute(input(), actor), 403, 'PLAN_LIMIT_REACHED');
  assert.equal(orm.core.Branch.rows.length, 1);
  assert.equal(orm.core.AuditLog.rows.length, 0);
  // Las sucursales eliminadas no ocupan cupo.
  const freed = harness({ branchLimit: 1, existing: [{ deletedAt: past }] });
  await freed.useCase.execute(input(), actor);
});

test('sin límite en el plan no toma el bloqueo', async () => {
  const { events, useCase } = harness({ branchLimit: null });
  await useCase.execute(input(), actor);
  assert.deepEqual(events, []);
});

test('código repetido: 409 BRANCH_CODE_ALREADY_EXISTS, también si lo detecta la base', async () => {
  const { useCase } = harness({ existing: [{ code: 'SEDE-1' }] });
  await rejectsWith(useCase.execute(input({ code: 'sede-1' }), actor), 409, 'BRANCH_CODE_ALREADY_EXISTS');

  // Un código de una sucursal eliminada se puede reutilizar.
  const reused = harness({ existing: [{ code: 'SEDE-1', deletedAt: past }] });
  await reused.useCase.execute(input({ code: 'SEDE-1' }), actor);

  const race = harness({
    failInsertWith: { code: '23505', constraint: 'branch_org_code_uidx_86acfd58' },
  });
  await rejectsWith(race.useCase.execute(input({ code: 'SEDE-2' }), actor), 409, 'BRANCH_CODE_ALREADY_EXISTS');
});

test('organización inexistente o inactiva: 404 ORGANIZATION_NOT_FOUND', async () => {
  const { useCase } = harness();
  await rejectsWith(
    useCase.execute(input({ organizationId: '00000000-0000-4000-8000-00000000ffff' }), actor),
    404,
    'ORGANIZATION_NOT_FOUND',
  );
  await rejectsWith(useCase.execute(input({ organizationId: INACTIVE }), actor), 404, 'ORGANIZATION_NOT_FOUND');
});

test('zona horaria no IANA: 400 INVALID_TIMEZONE sin abrir la transacción', async () => {
  const { orm, useCase } = harness();
  for (const timezone of ['Lima', 'GMT+5 cualquiera', 'America/Atlantis']) {
    await rejectsWith(useCase.execute(input({ timezone }), actor), 400, 'INVALID_TIMEZONE');
  }
  assert.equal(orm.core.Branch.rows.length, 0);
});

test('la ruta exige branches:create y el DTO exige organizationId, país ISO y sin campos extra', async () => {
  assert.equal(Reflect.getMetadata(CORE_ACCESS_KEY, BranchController.prototype.createBranch), 'branches:create');

  const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
  const meta = { type: 'body', metatype: CreateBranchRequestDto };
  const ok = await pipe.transform({ ...input({ country: 'pe' }), latitude: '-12.1' }, meta);
  assert.equal(ok.country, 'PE');
  assert.equal(ok.latitude, -12.1);

  for (const body of [
    { ...input(), organizationId: undefined },
    { ...input(), organizationId: 'no-uuid' },
    { ...input(), country: 'Perú' },
    { ...input(), name: '   ' },
    { ...input(), latitude: 120 },
    { ...input(), status: 'INACTIVE' },
  ]) {
    await assert.rejects(pipe.transform(body, meta), (error) => error.getStatus() === 400);
  }
});
