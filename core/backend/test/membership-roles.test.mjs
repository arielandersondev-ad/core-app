import test from 'node:test';
import assert from 'node:assert/strict';
import { PrismaMembershipRoleRepository } from '../dist/modules/user/infrastructure/prisma-membership-role.repository.js';
import { ReplaceMembershipRolesUseCase } from '../dist/modules/user/application/use-case/replace-membership-roles.use-case.js';
import { MembershipRoleAccessGuard } from '../dist/modules/user/presentation/http/guards/membership-role-access.guard.js';
import {
  ORGANIZATION_ROLE_MANAGER_PERMISSION,
  PLATFORM_ROLE_MANAGER_PERMISSION,
} from '../dist/modules/user/application/membership-role-rules.js';

// HAG-106: cambiar los roles de un usuario existente. Pueden hacerlo Core (sobre cualquier
// organización) y el propietario (solo en la suya y solo con roles propios de ella).

const ADMIN_ORG = '00000000-0000-4000-8000-00000000a000';
const CLINIC = '00000000-0000-4000-8000-00000000c001';
const OTHER = '00000000-0000-4000-8000-00000000c002';
const OWNER_ROLE = '00000000-0000-4000-8000-0000000000e1';
const DENTIST_ROLE = '00000000-0000-4000-8000-0000000000e2';
const RECEPTION_ROLE = '00000000-0000-4000-8000-0000000000e3';
const FOREIGN_ROLE = '00000000-0000-4000-8000-0000000000e4';
const GLOBAL_ROLE = '00000000-0000-4000-8000-0000000000e5';
const ASSIGN_PERMISSION = '00000000-0000-4000-8000-0000000000f1';
const OWNER_USER = '00000000-0000-4000-8000-0000000000a1';
const DENTIST_USER = '00000000-0000-4000-8000-0000000000a2';
const CORE_USER = '00000000-0000-4000-8000-0000000000a3';
const OWNER_MEMBERSHIP = '00000000-0000-4000-8000-0000000000b1';
const DENTIST_MEMBERSHIP = '00000000-0000-4000-8000-0000000000b2';
const CORE_MEMBERSHIP = '00000000-0000-4000-8000-0000000000b3';

process.env.CORE_ADMIN_ORGANIZATION_ID = ADMIN_ORG;

function table(rows) {
  const matches = (row, filter) => Object.entries(filter).every(([key, value]) => row[key] === value);
  return {
    rows,
    first: async (filter) => rows.find((row) => matches(row, filter)) ?? null,
    where: (filter) => ({
      all: async () => rows.filter((row) => matches(row, filter)).map((row) => ({ ...row })),
      first: async () => rows.find((row) => matches(row, filter)) ?? null,
      update: async (patch) => {
        for (const row of rows) if (matches(row, filter)) Object.assign(row, patch);
      },
    }),
    create: async (data) => {
      const row = { id: `row-${rows.length + 1}`, deletedAt: null, ...data };
      rows.push(row);
      return row;
    },
  };
}

function role(id, organizationId, code) {
  return { id, organizationId, code, name: code, description: null, deletedAt: null };
}

function harness() {
  const orm = { core: {
    Organization: table([
      { id: CLINIC, deletedAt: null },
      { id: OTHER, deletedAt: null },
      { id: ADMIN_ORG, deletedAt: null },
    ]),
    OrganizationMembership: table([
      { id: OWNER_MEMBERSHIP, userId: OWNER_USER, organizationId: CLINIC, status: 'ACTIVE', deletedAt: null },
      { id: DENTIST_MEMBERSHIP, userId: DENTIST_USER, organizationId: CLINIC, status: 'ACTIVE', deletedAt: null },
      { id: CORE_MEMBERSHIP, userId: CORE_USER, organizationId: ADMIN_ORG, status: 'ACTIVE', deletedAt: null },
    ]),
    OrganizationMembershipRole: table([
      { id: 'link-owner', membershipId: OWNER_MEMBERSHIP, roleId: OWNER_ROLE, deletedAt: null },
      { id: 'link-dentist', membershipId: DENTIST_MEMBERSHIP, roleId: DENTIST_ROLE, deletedAt: null },
    ]),
    Role: table([
      role(OWNER_ROLE, CLINIC, 'OWNER'),
      role(DENTIST_ROLE, CLINIC, 'DENTIST'),
      role(RECEPTION_ROLE, CLINIC, 'RECEPTION'),
      role(FOREIGN_ROLE, OTHER, 'OWNER'),
      role(GLOBAL_ROLE, null, 'SUPPORT'),
    ]),
    Permission: table([{ id: ASSIGN_PERMISSION, code: ORGANIZATION_ROLE_MANAGER_PERMISSION }]),
    RolePermission: table([{ id: 'rp-1', roleId: OWNER_ROLE, permissionId: ASSIGN_PERMISSION }]),
    AuditLog: table([]),
  } };
  const locks = [];
  const tx = { orm, execute: async () => { locks.push('locked'); } };
  const prisma = { orm, transaction: async (work) => work(tx) };
  const repository = new PrismaMembershipRoleRepository(prisma);
  const useCase = new ReplaceMembershipRolesUseCase(repository);
  const activeRoles = (membershipId) => orm.core.OrganizationMembershipRole.rows
    .filter((row) => row.membershipId === membershipId && row.deletedAt === null)
    .map((row) => row.roleId)
    .sort();
  return { orm, locks, repository, useCase, activeRoles };
}

const owner = { userId: OWNER_USER, membershipId: OWNER_MEMBERSHIP, scope: 'organization' };
const core = { userId: CORE_USER, membershipId: CORE_MEMBERSHIP, scope: 'platform' };

test('Core reemplaza los roles de cualquier usuario, incluidos los globales, y audita antes/después', async () => {
  const { orm, locks, useCase, activeRoles } = harness();
  const result = await useCase.execute({
    organizationId: CLINIC,
    userId: DENTIST_USER,
    roleIds: [RECEPTION_ROLE, GLOBAL_ROLE, RECEPTION_ROLE],
    actor: core,
  });

  assert.equal(result.changed, true);
  assert.deepEqual(activeRoles(DENTIST_MEMBERSHIP), [GLOBAL_ROLE, RECEPTION_ROLE].sort());
  assert.deepEqual(result.roles.map((r) => r.id).sort(), [GLOBAL_ROLE, RECEPTION_ROLE].sort());
  assert.ok(result.assignableRoles.some((r) => r.id === GLOBAL_ROLE && r.assignable));
  assert.ok(!result.assignableRoles.some((r) => r.id === FOREIGN_ROLE));
  assert.equal(locks.length, 1);
  // El vínculo retirado se conserva con borrado lógico.
  const removed = orm.core.OrganizationMembershipRole.rows.find((row) => row.id === 'link-dentist');
  assert.ok(removed.deletedAt instanceof Date);

  const [audit] = orm.core.AuditLog.rows;
  assert.equal(audit.action, 'MEMBERSHIP_ROLES_REPLACED');
  assert.equal(audit.resourceId, DENTIST_MEMBERSHIP);
  assert.equal(audit.userId, CORE_USER);
  assert.equal(audit.actorMembershipId, CORE_MEMBERSHIP);
  assert.deepEqual(audit.metadata.before, [DENTIST_ROLE]);
  assert.deepEqual(audit.metadata.after, [GLOBAL_ROLE, RECEPTION_ROLE].sort());
  assert.equal(audit.metadata.targetUserId, DENTIST_USER);
});

test('el propietario cambia los roles de su organización; repetir el cambio no escribe nada', async () => {
  const { orm, useCase, activeRoles } = harness();
  const input = { organizationId: CLINIC, userId: DENTIST_USER, roleIds: [DENTIST_ROLE, RECEPTION_ROLE], actor: owner };
  const first = await useCase.execute(input);
  assert.equal(first.changed, true);
  assert.deepEqual(activeRoles(DENTIST_MEMBERSHIP), [DENTIST_ROLE, RECEPTION_ROLE].sort());
  assert.ok(!first.assignableRoles.some((r) => r.scope === 'GLOBAL'));

  const second = await useCase.execute(input);
  assert.equal(second.changed, false);
  assert.equal(orm.core.AuditLog.rows.length, 1);
});

test('el propietario no concede roles globales ni retira los que Core asignó', async () => {
  const { orm, useCase, activeRoles } = harness();
  await assert.rejects(
    useCase.execute({ organizationId: CLINIC, userId: DENTIST_USER, roleIds: [GLOBAL_ROLE], actor: owner }),
    (error) => error.getStatus() === 403 && error.getResponse().code === 'ROLE_NOT_ASSIGNABLE',
  );
  assert.deepEqual(activeRoles(DENTIST_MEMBERSHIP), [DENTIST_ROLE]);

  // Core asigna un rol global; un cambio posterior del propietario lo conserva.
  await useCase.execute({ organizationId: CLINIC, userId: DENTIST_USER, roleIds: [DENTIST_ROLE, GLOBAL_ROLE], actor: core });
  const result = await useCase.execute({ organizationId: CLINIC, userId: DENTIST_USER, roleIds: [RECEPTION_ROLE], actor: owner });
  assert.deepEqual(activeRoles(DENTIST_MEMBERSHIP), [GLOBAL_ROLE, RECEPTION_ROLE].sort());
  assert.equal(result.roles.find((r) => r.id === GLOBAL_ROLE).assignable, false);
  assert.equal(orm.core.AuditLog.rows.length, 2);
});

test('rechaza roles de otra organización o inexistentes sin tocar las asignaciones', async () => {
  const { orm, useCase, activeRoles } = harness();
  for (const roleId of [FOREIGN_ROLE, '00000000-0000-4000-8000-000000000999']) {
    await assert.rejects(
      useCase.execute({ organizationId: CLINIC, userId: DENTIST_USER, roleIds: [DENTIST_ROLE, roleId], actor: core }),
      (error) => error.getStatus() === 400 && error.getResponse().code === 'INVALID_ROLE',
    );
  }
  assert.deepEqual(activeRoles(DENTIST_MEMBERSHIP), [DENTIST_ROLE]);
  assert.equal(orm.core.AuditLog.rows.length, 0);
});

test('no deja a la organización sin propietario, tampoco quitándoselo a sí mismo', async () => {
  const { useCase, activeRoles } = harness();
  for (const actor of [owner, core]) {
    await assert.rejects(
      useCase.execute({ organizationId: CLINIC, userId: OWNER_USER, roleIds: [DENTIST_ROLE], actor }),
      (error) => error.getStatus() === 409 && error.getResponse().code === 'LAST_ORGANIZATION_OWNER',
    );
  }
  assert.deepEqual(activeRoles(OWNER_MEMBERSHIP), [OWNER_ROLE]);

  // Con otro propietario activo, el primero sí puede dejar de serlo.
  await useCase.execute({ organizationId: CLINIC, userId: DENTIST_USER, roleIds: [OWNER_ROLE], actor: owner });
  await useCase.execute({ organizationId: CLINIC, userId: OWNER_USER, roleIds: [DENTIST_ROLE], actor: owner });
  assert.deepEqual(activeRoles(OWNER_MEMBERSHIP), [DENTIST_ROLE]);
});

test('responde 404 si el usuario no pertenece a la organización', async () => {
  const { useCase } = harness();
  await assert.rejects(
    useCase.execute({ organizationId: OTHER, userId: DENTIST_USER, roleIds: [], actor: core }),
    (error) => error.getStatus() === 404 && error.getResponse().code === 'MEMBERSHIP_NOT_FOUND',
  );
});

function guardContext(principal, organizationId) {
  const request = { user: principal, params: { organizationId } };
  return {
    request,
    context: { switchToHttp: () => ({ getRequest: () => request }) },
  };
}

function guardWith(grants) {
  return new MembershipRoleAccessGuard({
    hasPermission: async (principal, code) => (grants[principal.membershipId] ?? []).includes(code),
  });
}

const ownerPrincipal = { sub: OWNER_USER, membershipId: OWNER_MEMBERSHIP, organizationId: CLINIC };
const corePrincipal = { sub: CORE_USER, membershipId: CORE_MEMBERSHIP, organizationId: ADMIN_ORG };

test('guard: Core entra a cualquier organización; el propietario solo a la suya', async () => {
  const guard = guardWith({
    [CORE_MEMBERSHIP]: [PLATFORM_ROLE_MANAGER_PERMISSION],
    [OWNER_MEMBERSHIP]: [ORGANIZATION_ROLE_MANAGER_PERMISSION],
  });

  const asCore = guardContext(corePrincipal, OTHER);
  assert.equal(await guard.canActivate(asCore.context), true);
  assert.equal(asCore.request.roleAssignmentScope, 'platform');

  const asOwner = guardContext(ownerPrincipal, CLINIC);
  assert.equal(await guard.canActivate(asOwner.context), true);
  assert.equal(asOwner.request.roleAssignmentScope, 'organization');

  await assert.rejects(
    guard.canActivate(guardContext(ownerPrincipal, OTHER).context),
    (error) => error.getStatus() === 403 && error.getResponse().code === 'ROLE_ASSIGNMENT_FORBIDDEN',
  );
});

test('guard: sin permiso no entra, y el permiso de propietario no abre la organización administradora', async () => {
  const noGrants = guardWith({});
  await assert.rejects(noGrants.canActivate(guardContext(ownerPrincipal, CLINIC).context));

  // Un miembro de la administradora con solo el permiso de propietario no gestiona sus roles de plataforma.
  const ownerInAdmin = guardWith({ [CORE_MEMBERSHIP]: [ORGANIZATION_ROLE_MANAGER_PERMISSION] });
  await assert.rejects(
    ownerInAdmin.canActivate(guardContext(corePrincipal, ADMIN_ORG).context),
    (error) => error.getStatus() === 403,
  );
});

// HAG-117: los vínculos con roles que ya no son válidos se muestran aparte y se retiran al guardar.
const DELETED_ROLE = '00000000-0000-4000-8000-0000000000e6';
const DELETED_GLOBAL = '00000000-0000-4000-8000-0000000000e7';
const MISSING_ROLE = '00000000-0000-4000-8000-0000000000e8';

function harnessWithRetiredLinks() {
  const env = harness();
  const { orm } = env;
  orm.core.Role.rows.push(
    { ...role(DELETED_ROLE, CLINIC, 'OLD'), deletedAt: new Date('2026-01-01') },
    { ...role(DELETED_GLOBAL, null, 'OLD_SUPPORT'), deletedAt: new Date('2026-01-01') },
  );
  for (const [id, roleId] of [['link-deleted', DELETED_ROLE], ['link-deleted-global', DELETED_GLOBAL], ['link-missing', MISSING_ROLE], ['link-foreign', FOREIGN_ROLE]]) {
    orm.core.OrganizationMembershipRole.rows.push({ id, membershipId: DENTIST_MEMBERSHIP, roleId, deletedAt: null });
  }
  return env;
}

test('la consulta lista aparte los vínculos retirados, con su motivo', async () => {
  const { repository } = harnessWithRetiredLinks();
  const result = await repository.findMembershipRoles(CLINIC, DENTIST_USER, 'organization');
  assert.deepEqual(result.roles.map((r) => r.id), [DENTIST_ROLE]);
  assert.deepEqual(
    result.retiredRoles.map(({ id, reason }) => [id, reason]),
    [
      [FOREIGN_ROLE, 'OTHER_ORGANIZATION'],
      [DELETED_ROLE, 'DELETED'],
      [DELETED_GLOBAL, 'DELETED'],
      [MISSING_ROLE, 'NOT_FOUND'],
    ].sort((a, b) => a[0].localeCompare(b[0])),
  );
  assert.equal(result.retiredRoles.find((r) => r.id === MISSING_ROLE).name, null);
  assert.equal(result.retiredRoles.find((r) => r.id === DELETED_ROLE).name, 'OLD');
});

test('guardar retira los vínculos inválidos, también los globales borrados con el propietario, y los audita', async () => {
  for (const actor of [owner, core]) {
    const { orm, useCase, activeRoles } = harnessWithRetiredLinks();
    // Mismo rol visible que ya tenía: el único cambio es la limpieza.
    const result = await useCase.execute({ organizationId: CLINIC, userId: DENTIST_USER, roleIds: [DENTIST_ROLE], actor });
    assert.equal(result.changed, true, actor.scope);
    assert.deepEqual(activeRoles(DENTIST_MEMBERSHIP), [DENTIST_ROLE]);
    assert.deepEqual(result.retiredRoles, []);
    const [audit] = orm.core.AuditLog.rows;
    assert.deepEqual(audit.metadata.removed, [DELETED_ROLE, DELETED_GLOBAL, MISSING_ROLE, FOREIGN_ROLE].sort());
    assert.deepEqual(
      audit.metadata.retired.map((r) => r.roleId),
      [DELETED_ROLE, DELETED_GLOBAL, MISSING_ROLE, FOREIGN_ROLE].sort(),
    );
  }
});

test('un rol eliminado no se puede volver a pedir', async () => {
  const { useCase } = harnessWithRetiredLinks();
  await assert.rejects(
    useCase.execute({ organizationId: CLINIC, userId: DENTIST_USER, roleIds: [DENTIST_ROLE, DELETED_ROLE], actor: core }),
    (error) => error.getStatus() === 400 && error.getResponse().code === 'INVALID_ROLE',
  );
});
