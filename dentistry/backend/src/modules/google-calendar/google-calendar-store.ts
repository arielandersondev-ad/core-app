import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../common/infrastructure/prisma.service.js';
import { TimeZoneResolver } from '../../common/infrastructure/time-zone.resolver.js';
import { db } from '../../prisma/db.js';
import { isModuleEnabled } from '../auth/application/contracts/plan-entitlements.js';
import { PlanEntitlementsReader } from '../auth/application/ports/plan-entitlements.reader.js';
import { PractitionerDirectory } from '../practitioner/domain/repositories/practitioner.directory.js';
import type { CalendarOwner } from './google-calendar-oauth.js';

const IDLE = new Date(0);
const LEASE_MS = 120_000;

export type CalendarAccess =
  | { allowed: true; branchIds: string[] }
  | { allowed: false; reason: 'PLAN_NOT_INCLUDED' | 'PRACTITIONER_INELIGIBLE' };

const ineligible: CalendarAccess = { allowed: false, reason: 'PRACTITIONER_INELIGIBLE' };

@Injectable()
export class GoogleCalendarStore {
  constructor(
    private readonly prisma: PrismaService,
    private readonly practitioners: PractitionerDirectory,
    private readonly entitlements: PlanEntitlementsReader,
    private readonly timeZones: TimeZoneResolver,
  ) {}

  connection(owner: CalendarOwner) {
    return this.prisma.orm.dentistry.GoogleCalendarConnection.first(owner);
  }

  async access(owner: CalendarOwner): Promise<CalendarAccess> {
    const plan = await this.entitlements.read(owner.organizationId);
    if (!plan || !isModuleEnabled(plan, 'appointments') || !isModuleEnabled(plan, 'googleCalendar')) {
      return { allowed: false, reason: 'PLAN_NOT_INCLUDED' };
    }
    const { core } = this.prisma.orm;
    const [org, branches, roles, permission] = await Promise.all([
      core.Organization.first({ id: owner.organizationId, status: 'ACTIVE', deletedAt: null }),
      core.OrganizationMembershipBranch.where({ membershipId: owner.practitionerMembershipId, deletedAt: null }).all(),
      core.OrganizationMembershipRole.where({ membershipId: owner.practitionerMembershipId, deletedAt: null }).all(),
      core.Permission.first({ code: 'dentistry:appointments:read' }),
    ]);
    if (!org || !permission || !branches.length || !roles.length) return ineligible;
    const roleIds = roles.map((role) => String(role.roleId));
    const matching = await core.RolePermission.where({ permissionId: permission.id })
      .where((grant) => grant.roleId.in(roleIds)).all();
    if (!matching.length) return ineligible;
    const validRoles = await core.Role.where({ deletedAt: null })
      .where((role) => role.id.in(matching.map((grant) => String(grant.roleId)))).all();
    if (!validRoles.some((role) => role.organizationId === null || role.organizationId === owner.organizationId)) return ineligible;
    const practitioners = await this.practitioners.list({
      organizationId: owner.organizationId,
      branchIds: branches.map((row) => String(row.branchId)),
    });
    const branchIds = practitioners.find((p) => p.membershipId === owner.practitionerMembershipId)?.branchIds ?? [];
    return branchIds.length ? { allowed: true, branchIds } : ineligible;
  }

  async upcoming(owner: CalendarOwner, branchIds: string[], now: Date) {
    const { organizationId, practitionerMembershipId } = owner;
    const [appointments, zones] = await Promise.all([
      branchIds.length ? this.prisma.orm.dentistry.Appointment.where({ organizationId, practitionerMembershipId })
        .where((row) => row.branchId.in(branchIds))
        .where((row) => row.scheduledStartAt.gte(now))
        .where((row) => row.status.in(['SCHEDULED', 'CONFIRMED', 'WAITING_ROOM', 'IN_PROGRESS']))
        .select('id', 'organizationId', 'practitionerMembershipId', 'branchId', 'status', 'scheduledStartAt', 'scheduledEndAt')
        .all() : [],
      this.timeZones.forBranches(owner.organizationId, branchIds),
    ]);
    return { appointments, branchZones: zones.branches };
  }

  save(owner: CalendarOwner, account: { subject: string; email: string; ciphertext?: string }, cleanupConnectionId?: string) {
    return this.prisma.transaction(async (tx) => {
      const key = ['dentistry', 'google-calendar', owner.organizationId, owner.practitionerMembershipId].join(':');
      await tx.execute(db.raw.sql`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0)) AS locked`
        .returnsRow({ locked: 'pg/text@1' }).build());
      const table = tx.orm.dentistry.GoogleCalendarConnection;
      const existing = await table.first(owner);
      if (cleanupConnectionId && (!existing || existing.id !== cleanupConnectionId ||
          existing.status !== 'RECONNECT_REQUIRED' || !existing.removeUpcomingEvents)) return 'busy';
      if (existing?.removeUpcomingEvents && !cleanupConnectionId) return 'busy';
      if (existing && existing.googleAccountSubject !== account.subject) return 'different-account';
      if (!account.ciphertext) return 'missing-refresh-token';
      const now = new Date();
      const data = {
        googleAccountEmail: account.email,
        refreshTokenCiphertext: account.ciphertext,
        status: cleanupConnectionId ? 'DISCONNECTING' : 'ACTIVE',
        lastErrorCode: null,
        nextSyncAt: now,
        leaseExpiresAt: IDLE,
        leaseId: null,
      };
      if (existing) {
        const updated = await table.where({
          id: existing.id, status: existing.status, removeUpcomingEvents: existing.removeUpcomingEvents,
        })
          .where((row) => row.leaseExpiresAt.lte(now))
          .where((row) => row.status.neq('DISCONNECTING'))
          .update(data);
        return updated ? 'saved' : 'busy';
      }
      await table.create({ ...owner, ...data, googleAccountSubject: account.subject });
      return 'saved';
    });
  }

  requestSync(owner: CalendarOwner) {
    return this.prisma.orm.dentistry.GoogleCalendarConnection.where({ ...owner, status: 'ACTIVE' })
      .update({ nextSyncAt: new Date() });
  }

  requestDisconnect(owner: CalendarOwner, removeUpcomingEvents: boolean) {
    return this.prisma.orm.dentistry.GoogleCalendarConnection.where(owner).update({
      status: 'DISCONNECTING',
      nextSyncAt: new Date(),
      removeUpcomingEvents,
    });
  }

  async claim(now: Date) {
    const table = this.prisma.orm.dentistry.GoogleCalendarConnection;
    const due = table.where((row) => row.status.in(['ACTIVE', 'DISCONNECTING']))
      .where((row) => row.nextSyncAt.lte(now))
      .where((row) => row.leaseExpiresAt.lte(now));
    const row = await due.orderBy((item) => item.nextSyncAt.asc()).first();
    if (!row) return null;
    return due.where({ id: row.id }).update({
      leaseId: randomUUID(), leaseExpiresAt: new Date(now.getTime() + LEASE_MS),
    });
  }

  private leased(lease: Pick<CalendarConnection, 'id' | 'leaseId'>) {
    return this.prisma.orm.dentistry.GoogleCalendarConnection.where(lease);
  }

  setCalendar(lease: CalendarConnection, calendarReference: string) {
    return this.leased({ id: lease.id, leaseId: lease.leaseId }).update({ calendarReference });
  }

  async finish(lease: CalendarConnection, nextSyncAt: Date, result: {
    lastSyncedAt?: Date;
    lastErrorCode: string | null;
    reconnect?: boolean;
    clearCalendar?: boolean;
  }) {
    // A command recorded during this run already set the next deadline.
    const byLease = { id: lease.id, leaseId: lease.leaseId };
    const updated = await this.leased(byLease).where({ status: lease.status, nextSyncAt: lease.nextSyncAt })
      .update({
        nextSyncAt,
        leaseId: null,
        leaseExpiresAt: IDLE,
        lastSyncedAt: result.lastSyncedAt,
        lastErrorCode: result.lastErrorCode,
        status: result.reconnect ? 'RECONNECT_REQUIRED' : lease.status,
        calendarReference: result.clearCalendar ? null : undefined,
      });
    if (!updated) await this.leased(byLease).update({ leaseId: null, leaseExpiresAt: IDLE });
  }

  async remove(lease: CalendarConnection) {
    await this.leased({ id: lease.id, leaseId: lease.leaseId }).where({ status: 'DISCONNECTING' }).delete();
  }
}

export type CalendarConnection = NonNullable<Awaited<ReturnType<GoogleCalendarStore['connection']>>>;
