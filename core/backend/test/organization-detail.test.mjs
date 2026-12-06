import 'reflect-metadata';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HttpException, ValidationPipe } from '@nestjs/common';
import { GetOrganizationUseCase } from '../dist/modules/organization/application/use-case/get-organization.use-case.js';
import { GetBranchSummaryUseCase } from '../dist/modules/organization/application/use-case/get-branch-summary.use-case.js';
import { PrismaOrganizationRepository } from '../dist/modules/organization/infrastructure/prisma-organization.repository.js';
import { PrismaBranchRepository } from '../dist/modules/organization/infrastructure/prisma-branch.repository.js';
import { OrganizationController } from '../dist/modules/organization/presentation/http/organization.controller.js';
import { BranchController } from '../dist/modules/organization/presentation/http/branch.controller.js';
import { OrganizationIdParamsDto } from '../dist/modules/organization/presentation/dto/organization-params.dto.js';
import { ListOrganizationsQueryDto } from '../dist/modules/organization/presentation/dto/list-organizations.query.dto.js';
import { CORE_ACCESS_KEY } from '../dist/modules/auth/presentation/http/decorators/require-core-access.decorator.js';

// HAG-143: detalle de una organización, filtro por país y totales de sucursales sin
// depender de la primera página de GET /organizations.

const ALFA = '00000000-0000-4000-8000-00000000c001';
const BETA = '00000000-0000-4000-8000-00000000c002';
const GAMMA = '00000000-0000-4000-8000-00000000c003';
const BORRADA = '00000000-0000-4000-8000-00000000c004';
const MISSING = '00000000-0000-4000-8000-00000000c0ff';
const now = new Date('2026-01-01T00:00:00Z');

const field = (name) => ({
  in: (list) => (row) => list.includes(row[name]),
  asc: () => ({ name, dir: 1 }),
});
const model = new Proxy({}, { get: (_target, name) => field(name) });
const matches = (row, filter) => Object.entries(filter).every(([key, value]) => row[key] === value);

function query(rows, state = { predicates: [], order: [], skip: 0, take: Infinity }) {
  const next = (patch) => query(rows, { ...state, ...patch });
  const filtered = () => rows.filter((row) => state.predicates.every((predicate) => predicate(row)));
  const all = async () => {
    const out = filtered();
    out.sort((a, b) => {
      for (const { name, dir } of state.order) {
        if (a[name] < b[name]) return -dir;
        if (a[name] > b[name]) return dir;
      }
      return 0;
    });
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
    aggregate: async (build) => build({ count: () => filtered().length }),
  };
}

function table(rows) {
  return {
    rows,
    first: async (filter) => query(rows).where(filter).first(),
    where: (filter) => query(rows).where(filter),
  };
}

const organization = (id, name, country, extra = {}) => ({
  id, name, legalName: null, taxId: null, email: null, phone: null, website: null, country,
  timezone: 'America/Lima', status: 'ACTIVE', deletedAt: null, createdAt: now, updatedAt: now, ...extra,
});
const branch = (id, organizationId, status, extra = {}) => ({ id, organizationId, status, deletedAt: null, ...extra });

function harness() {
  const orm = { core: {
    Organization: table([
      organization(ALFA, 'Alfa', 'PE'),
      organization(BETA, 'Beta', 'BO', { status: 'INACTIVE' }),
      organization(GAMMA, 'Gamma', 'PE'),
      organization(BORRADA, 'Borrada', 'PE', { deletedAt: now }),
    ]),
    Branch: table([
      branch('b1', ALFA, 'ACTIVE'),
      branch('b2', ALFA, 'INACTIVE'),
      branch('b3', BETA, 'ACTIVE'),
      branch('b4', GAMMA, 'ACTIVE', { deletedAt: now }),
      branch('b5', BORRADA, 'ACTIVE'),
    ]),
  } };
  const prisma = { orm };
  return {
    organizations: new PrismaOrganizationRepository(prisma, null, null),
    branches: new PrismaBranchRepository(prisma, null),
  };
}

test('devuelve una organización y 404 ORGANIZATION_NOT_FOUND si no existe o está eliminada', async () => {
  const { organizations } = harness();
  const useCase = new GetOrganizationUseCase(organizations);
  const beta = await useCase.execute(BETA);
  assert.equal(beta.name, 'Beta');
  assert.equal(beta.status, 'INACTIVE');

  for (const id of [MISSING, BORRADA]) {
    await assert.rejects(useCase.execute(id), (error) => {
      assert.ok(error instanceof HttpException);
      assert.equal(error.getStatus(), 404);
      assert.equal(error.getResponse().code, 'ORGANIZATION_NOT_FOUND');
      return true;
    });
  }
});

test('el listado filtra por país y estado con el total real', async () => {
  const { organizations } = harness();
  const peru = await organizations.listOrganizations({ country: 'pe', limit: 1 });
  assert.deepEqual(peru.items.map((item) => item.id), [ALFA]);
  assert.equal(peru.total, 2);
  assert.equal(peru.hasMore, true);

  const inactive = await organizations.listOrganizations({ status: 'inactive' });
  assert.deepEqual(inactive.items.map((item) => item.id), [BETA]);
});

test('el resumen cuenta sucursales no eliminadas de organizaciones no eliminadas', async () => {
  const { branches } = harness();
  assert.deepEqual(await new GetBranchSummaryUseCase(branches).execute(), { total: 3, active: 2 });
});

test('las rutas exigen organizations:read y los DTO validan id y país', async () => {
  assert.equal(Reflect.getMetadata(CORE_ACCESS_KEY, OrganizationController.prototype.getOrganization), 'organizations:read');
  assert.equal(Reflect.getMetadata(CORE_ACCESS_KEY, BranchController.prototype.getSummary), 'organizations:read');

  const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
  const params = { type: 'param', metatype: OrganizationIdParamsDto };
  await pipe.transform({ organizationId: ALFA }, params);
  await assert.rejects(pipe.transform({ organizationId: 'setup' }, params), (error) => error.getStatus() === 400);

  const queryMeta = { type: 'query', metatype: ListOrganizationsQueryDto };
  assert.equal((await pipe.transform({ country: 'pe' }, queryMeta)).country, 'pe');
  for (const bad of [{ country: 'Perú' }, { country: 'P' }]) {
    await assert.rejects(pipe.transform(bad, queryMeta), (error) => error.getStatus() === 400);
  }
});
