import 'reflect-metadata';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HttpException, ValidationPipe } from '@nestjs/common';
import { GetUserUseCase } from '../dist/modules/user/application/use-case/get-user.use-case.js';
import { PrismaUserRepository } from '../dist/modules/user/infrastructure/prisma-user.repository.js';
import { UserController } from '../dist/modules/user/presentation/http/user.controller.js';
import { ListUsersQueryDto } from '../dist/modules/user/presentation/dto/list-users.query.dto.js';
import { UserIdParamsDto } from '../dist/modules/user/presentation/dto/reset-user-password.dto.js';
import { CORE_ACCESS_KEY } from '../dist/modules/auth/presentation/http/decorators/require-core-access.decorator.js';

// HAG-141: detalle de un usuario y miembros de una organización o sucursal sin depender
// de la primera página de GET /users.

const CLINIC = '00000000-0000-4000-8000-00000000c001';
const OTHER_CLINIC = '00000000-0000-4000-8000-00000000c002';
const BRANCH = '00000000-0000-4000-8000-0000000000d1';
const OTHER_BRANCH = '00000000-0000-4000-8000-0000000000d2';
const ROLE = '00000000-0000-4000-8000-0000000000e1';
const ANA = '00000000-0000-4000-8000-0000000000a1';
const BETO = '00000000-0000-4000-8000-0000000000a2';
const CARLA = '00000000-0000-4000-8000-0000000000a3';
const DELETED = '00000000-0000-4000-8000-0000000000a4';
const MISSING = '00000000-0000-4000-8000-0000000000ff';

const day = (n) => new Date(Date.UTC(2026, 0, n));

// Campo del modelo dentro de where/orderBy: devuelve predicados y órdenes que entiende la tabla.
const field = (name) => ({
  in: (list) => (row) => list.includes(row[name]),
  asc: () => ({ name, dir: 1 }),
  desc: () => ({ name, dir: -1 }),
});
const model = new Proxy({}, { get: (_target, name) => field(name) });
const matches = (row, filter) => Object.entries(filter).every(([key, value]) => row[key] === value);

function query(rows, log, state = { predicates: [], order: [], skip: 0, take: Infinity }) {
  const next = (patch) => query(rows, log, { ...state, ...patch });
  const filtered = () => rows.filter((row) => state.predicates.every((predicate) => predicate(row)));
  const all = async () => {
    log.push('read');
    const out = filtered();
    if (state.order.length > 0) {
      out.sort((a, b) => {
        for (const { name, dir } of state.order) {
          if (a[name] < b[name]) return -dir;
          if (a[name] > b[name]) return dir;
        }
        return 0;
      });
    }
    return out.slice(state.skip, state.skip + state.take).map((row) => ({ ...row }));
  };
  return {
    where: (filter) => next({
      predicates: [
        ...state.predicates,
        typeof filter === 'function' ? filter(model) : (row) => matches(row, filter),
      ],
    }),
    orderBy: (orders) => next({ order: orders.map((order) => order(model)) }),
    skip: (skip) => next({ skip }),
    take: (take) => next({ take }),
    all,
    first: async () => (await all())[0] ?? null,
    aggregate: async () => {
      log.push('count');
      return { totalItems: filtered().length };
    },
  };
}

function table(rows) {
  const log = [];
  return {
    rows,
    log,
    first: async (filter) => query(rows, log).where(filter).first(),
    where: (filter) => query(rows, log).where(filter),
    all: async () => query(rows, log).all(),
  };
}

const user = (id, lastName, createdAt, extra = {}) => ({
  id, email: `${lastName.toLowerCase()}@clinic.test`, firstName: 'N', lastName, phone: null,
  status: 'ACTIVE', emailVerifiedAt: null, deletedAt: null, createdAt, updatedAt: createdAt, ...extra,
});
const membership = (id, userId, organizationId, extra = {}) => ({
  id, userId, organizationId, status: 'ACTIVE', deletedAt: null, createdAt: day(1), ...extra,
});

function harness() {
  const orm = { core: {
    User: table([
      user(ANA, 'Alva', day(3)),
      user(BETO, 'Bravo', day(5)),
      user(CARLA, 'Castro', day(4)),
      user(DELETED, 'Duarte', day(6), { deletedAt: day(7) }),
    ]),
    Organization: table([
      { id: CLINIC, name: 'Clínica', deletedAt: null },
      { id: OTHER_CLINIC, name: 'Otra', deletedAt: null },
    ]),
    Branch: table([
      { id: BRANCH, organizationId: CLINIC, name: 'Sede Centro', deletedAt: null },
      { id: OTHER_BRANCH, organizationId: CLINIC, name: 'Sede Norte', deletedAt: null },
    ]),
    OrganizationMembership: table([
      membership('m-ana', ANA, CLINIC),
      membership('m-ana-old', ANA, OTHER_CLINIC, { status: 'REMOVED', deletedAt: day(2) }),
      membership('m-beto', BETO, CLINIC, { status: 'SUSPENDED' }),
      membership('m-carla', CARLA, OTHER_CLINIC),
      membership('m-deleted', DELETED, CLINIC),
    ]),
    OrganizationMembershipBranch: table([
      { id: 'mb-ana', membershipId: 'm-ana', branchId: BRANCH, deletedAt: null },
      { id: 'mb-beto', membershipId: 'm-beto', branchId: OTHER_BRANCH, deletedAt: null },
      { id: 'mb-beto-old', membershipId: 'm-beto', branchId: BRANCH, deletedAt: day(2) },
      { id: 'mb-deleted', membershipId: 'm-deleted', branchId: BRANCH, deletedAt: null },
    ]),
    OrganizationMembershipRole: table([
      { id: 'mr-ana', membershipId: 'm-ana', roleId: ROLE, deletedAt: null },
    ]),
    Role: table([{ id: ROLE, name: 'Odontólogo', deletedAt: null }]),
  } };
  const repository = new PrismaUserRepository({ orm }, null);
  return { orm, repository, useCase: new GetUserUseCase(repository) };
}

async function rejectsWith(promise, status, code) {
  await assert.rejects(promise, (error) => {
    assert.ok(error instanceof HttpException);
    assert.equal(error.getStatus(), status);
    assert.equal(error.getResponse().code, code);
    return true;
  });
}

test('devuelve un usuario con la forma de la lista y sin membresías dadas de baja', async () => {
  const { useCase } = harness();
  const ana = await useCase.execute(ANA);

  assert.equal(ana.id, ANA);
  assert.equal(ana.email, 'alva@clinic.test');
  assert.deepEqual(ana.memberships, [{
    membershipId: 'm-ana',
    organizationId: CLINIC,
    status: 'ACTIVE',
    organizationName: 'Clínica',
    branchIds: [BRANCH],
    branchNames: ['Sede Centro'],
    roleNames: ['Odontólogo'],
  }]);

  // Las asignaciones a sucursal eliminadas no se muestran.
  const beto = await useCase.execute(BETO);
  assert.deepEqual(beto.memberships.map((item) => [item.status, item.branchNames]), [['SUSPENDED', ['Sede Norte']]]);
});

test('usuario inexistente o eliminado: 404 USER_NOT_FOUND', async () => {
  const { useCase } = harness();
  await rejectsWith(useCase.execute(MISSING), 404, 'USER_NOT_FOUND');
  await rejectsWith(useCase.execute(DELETED), 404, 'USER_NOT_FOUND');
});

test('filtra por organización con el total real y no por la primera página', async () => {
  const { repository } = harness();
  const page = await repository.listUsers({ organizationId: CLINIC, page: 1, limit: 1 });
  assert.deepEqual(page.items.map((item) => item.id), [ANA]);
  assert.equal(page.total, 2);
  assert.equal(page.hasMore, true);

  const second = await repository.listUsers({ organizationId: CLINIC, page: 2, limit: 1 });
  assert.deepEqual(second.items.map((item) => item.id), [BETO]);

  // La membresía dada de baja de Ana en la otra organización no la hace miembro.
  const other = await repository.listUsers({ organizationId: OTHER_CLINIC });
  assert.deepEqual(other.items.map((item) => item.id), [CARLA]);
});

test('filtra por sucursal solo con asignaciones vigentes', async () => {
  const { repository } = harness();
  const centro = await repository.listUsers({ organizationId: CLINIC, branchId: BRANCH });
  assert.deepEqual(centro.items.map((item) => item.id), [ANA]);
  assert.equal(centro.total, 1);

  const norte = await repository.listUsers({ branchId: OTHER_BRANCH });
  assert.deepEqual(norte.items.map((item) => item.id), [BETO]);

  // Sucursal de otra organización: ningún miembro.
  const mismatch = await repository.listUsers({ organizationId: OTHER_CLINIC, branchId: BRANCH });
  assert.equal(mismatch.total, 0);
});

test('sin miembros no consulta usuarios', async () => {
  const { orm, repository } = harness();
  const empty = await repository.listUsers({ organizationId: '00000000-0000-4000-8000-00000000c0ff' });
  assert.deepEqual(empty.items, []);
  assert.equal(empty.total, 0);
  assert.deepEqual(orm.core.User.log, []);
});

test('sort=recent ordena por fecha de alta descendente', async () => {
  const { repository } = harness();
  const recent = await repository.listUsers({ sort: 'recent' });
  assert.deepEqual(recent.items.map((item) => item.id), [BETO, CARLA, ANA]);
  const byName = await repository.listUsers({});
  assert.deepEqual(byName.items.map((item) => item.id), [ANA, BETO, CARLA]);
});

test('la ruta exige users:read y los DTO validan UUID y orden', async () => {
  assert.equal(Reflect.getMetadata(CORE_ACCESS_KEY, UserController.prototype.getUser), 'users:read');

  const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
  const params = { type: 'param', metatype: UserIdParamsDto };
  await pipe.transform({ userId: ANA }, params);
  await assert.rejects(pipe.transform({ userId: 'no-uuid' }, params), (error) => error.getStatus() === 400);

  const queryMeta = { type: 'query', metatype: ListUsersQueryDto };
  const ok = await pipe.transform({ organizationId: CLINIC, branchId: BRANCH, sort: 'recent', limit: '100' }, queryMeta);
  assert.equal(ok.limit, 100);
  for (const bad of [{ organizationId: 'all' }, { branchId: 'x' }, { sort: 'email' }, { limit: '101' }]) {
    await assert.rejects(pipe.transform(bad, queryMeta), (error) => error.getStatus() === 400);
  }
});
