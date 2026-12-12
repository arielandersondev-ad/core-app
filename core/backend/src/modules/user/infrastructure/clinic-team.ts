import { ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../../../common/infrastructure/prisma.service.js';
import type { TransactionContext } from '../../../common/infrastructure/prisma-tx.js';
import type { AuthenticatedPrincipal } from '../../auth/application/contracts/authenticated-principal.js';
import { coreAdminOrganizationId } from '../application/membership-role-rules.js';

const READ = 'dentistry:team:read';
const STATUS = 'dentistry:team:status';
const ROLES = 'dentistry:team:roles';

type Orm = TransactionContext['orm'];

function denied(): never {
  throw new ForbiddenException('No tienes acceso a esta operación del equipo.');
}

function includesTeam(snapshot: unknown): boolean {
  if (!snapshot || typeof snapshot !== 'object' || !('features' in snapshot)) return false;
  const features = snapshot.features;
  return !!features && typeof features === 'object' && 'teamManagement' in features &&
    features.teamManagement === true;
}

/** Lee también el estado actual del actor. Una autorización solo en el JWT podría estar desactualizada. */
export async function readClinicTeam(orm: Orm, principal: AuthenticatedPrincipal) {
  const { organizationId, membershipId, sub, permissions } = principal;
  const admin = coreAdminOrganizationId();
  if (organizationId === admin || !permissions.includes(READ)) denied();
  const core = orm.core;
  const [organization, plans, session] = await Promise.all([
    core.Organization.first({ id: organizationId }),
    core.OrganizationPlanAssignment.where({ organizationId, vertical: 'DENTISTRY' }).all(),
    core.AuthSession.first({ id: principal.sessionId }),
  ]);
  const now = new Date();
  if (!session || String(session.userId) !== sub || session.revokedAt || session.expiresAt <= now) {
    throw new UnauthorizedException('Sesión revocada o expirada');
  }
  const current = plans.find((plan) => ['ACTIVE', 'TRIALING'].includes(plan.status) &&
    plan.startsAt <= now && now < plan.endsAt);
  if (!organization || organization.deletedAt || organization.status !== 'ACTIVE' ||
    !includesTeam(current?.entitlementsSnapshot)) denied();

  const memberships = await core.OrganizationMembership.where({ organizationId, deletedAt: null }).all();
  if (!memberships.some((m) => String(m.id) === membershipId && String(m.userId) === sub && m.status === 'ACTIVE')) denied();
  const userIds = memberships.map((m) => String(m.userId));
  const membershipIds = memberships.map((m) => String(m.id));
  const [users, links, localRoles, administrators] = await Promise.all([
    core.User.where({ deletedAt: null }).where((u) => u.id.in(userIds)).all(),
    core.OrganizationMembershipRole.where({ deletedAt: null }).where((r) => r.membershipId.in(membershipIds)).all(),
    core.Role.where({ organizationId, deletedAt: null }).all(),
    admin ? core.OrganizationMembership.where({ organizationId: admin, deletedAt: null })
      .where((m) => m.userId.in(userIds)).all() : [],
  ]);
  const actor = users.find((u) => String(u.id) === sub);
  if (!actor || actor.status !== 'ACTIVE') denied();

  // No se resuelven roles de otras organizaciones. Los globales se muestran como solo lectura.
  const linked = [...new Set(links.map((r) => String(r.roleId)))];
  const globals = linked.length ? await core.Role.where({ organizationId: null, deletedAt: null })
    .where((r) => r.id.in(linked)).all() : [];
  const roles = [...localRoles, ...globals];
  const ids = roles.map((r) => String(r.id));
  const grants = ids.length ? await core.RolePermission.where((g) => g.roleId.in(ids)).all() : [];
  const permissionIds = [...new Set(grants.map((g) => String(g.permissionId)))];
  const codes = new Map((permissionIds.length
    ? await core.Permission.where((p) => p.id.in(permissionIds)).all() : []
  ).map((p) => [String(p.id), p.code]));
  const byRole = new Map<string, Set<string>>();
  for (const grant of grants) {
    const code = codes.get(String(grant.permissionId));
    if (!code) denied();
    const key = String(grant.roleId);
    const assigned = byRole.get(key) ?? new Set<string>();
    assigned.add(code);
    byRole.set(key, assigned);
  }
  const byMember = new Map<string, string[]>();
  for (const link of links) {
    const key = String(link.membershipId);
    const assigned = byMember.get(key) ?? [];
    assigned.push(String(link.roleId));
    byMember.set(key, assigned);
  }
  const actorCodes = new Set((byMember.get(membershipId) ?? []).flatMap((id) => [...(byRole.get(id) ?? [])]));
  const has = (code: string) => permissions.includes(code) && actorCodes.has(code);
  if (!has(READ)) denied();
  const canDelegate = (id: string) => [...(byRole.get(id) ?? [])].every((code) =>
    code.startsWith('dentistry:') && has(code));
  const assignableRoles = has(ROLES) ? localRoles.filter((r) => canDelegate(String(r.id)))
    .map((r) => ({ id: String(r.id), name: r.name })).sort((a, b) => a.name.localeCompare(b.name, 'es')) : [];

  const byId = new Map(roles.map((r) => [String(r.id), r]));
  const protectedUsers = new Set(administrators.map((m) => String(m.userId)));
  const userById = new Map(users.map((u) => [String(u.id), u]));
  const members = memberships.flatMap((m) => {
    const userId = String(m.userId);
    const user = userById.get(userId);
    if (!user || !['ACTIVE', 'SUSPENDED'].includes(m.status)) return [];
    const assigned = byMember.get(String(m.id)) ?? [];
    const valid = assigned.flatMap((id) => {
      const role = byId.get(id);
      return role ? [{ id, name: role.name, global: role.organizationId === null }] : [];
    });
    // Nunca limpiar enlaces ajenos/inválidos desde Equipo ni modificar el acceso propio o de Core.
    const mutable = userId !== sub && !protectedUsers.has(userId) && user.status === 'ACTIVE' &&
      assigned.length === valid.length;
    return [{
      userId,
      name: [user.firstName, user.lastName].filter(Boolean).join(' ').trim() || user.email,
      status: m.status,
      isSelf: userId === sub,
      roles: valid,
      // Suspender o reactivar afecta al acceso completo, incluidas las funciones globales.
      canChangeStatus: mutable && has(STATUS) && assigned.every((id) =>
        [...(byRole.get(id) ?? [])].every((code) => actorCodes.has(code))),
      // Solo el propio actor con lectura y gestión vigentes puede cambiar roles de terceros.
      // Así permanece al menos un gestor activo de Equipo, además de la protección del dueño de Core.
      canChangeRoles: mutable && m.status === 'ACTIVE' && has(ROLES) &&
        valid.every((role) => role.global || canDelegate(role.id)),
    }];
  }).sort((a, b) => a.name.localeCompare(b.name, 'es'));
  return { members, assignableRoles };
}

/** Dentro de la misma transacción y después del bloqueo compartido con las operaciones de Core. */
export async function assertClinicTeamChange(
  orm: Orm, principal: AuthenticatedPrincipal, organizationId: string, userId: string,
  operation: 'suspend' | 'reactivate' | 'remove' | readonly string[],
) {
  if (principal.organizationId !== organizationId || operation === 'remove') denied();
  const team = await readClinicTeam(orm, principal);
  const target = team.members.find((member) => member.userId === userId);
  if (!target) throw new NotFoundException('La membresía no existe en esta clínica.');
  if (typeof operation === 'string') {
    if (!target.canChangeStatus) denied();
  } else if (!target.canChangeRoles || operation.some((id) => !team.assignableRoles.some((r) => r.id === id))) {
    denied();
  }
}

@Injectable()
export class ClinicTeamReader {
  constructor(private readonly prisma: PrismaService) {}

  list(principal: AuthenticatedPrincipal) {
    return readClinicTeam(this.prisma.orm as Orm, principal);
  }
}
