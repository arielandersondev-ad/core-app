import { ConflictException, Injectable } from '@nestjs/common';
import type { TransactionContext } from '../../../common/infrastructure/prisma-tx.js';
import { writeAuditLog } from '../../../common/infrastructure/prisma-audit.writer.js';
import { PrismaService } from '../../../common/infrastructure/prisma.service.js';
import { TimeZoneResolver } from '../../../common/infrastructure/time-zone.resolver.js';
import {
  civilDateIn,
  endOfDayIn,
  startOfDayIn,
} from '../../../common/time/zoned-time.js';
import {
  AppointmentErrors,
  MAX_APPOINTMENT_ROWS,
} from '../application/appointment.errors.js';
import {
  Appointment,
  type AppointmentStatus,
} from '../domain/entities/appointment.entity.js';
import {
  AppointmentRepository,
  type AppointmentModification,
  AppointmentReferences,
  CheckOverlapParams,
  FindAppointmentsFilters,
} from '../domain/repositories/appointment.repository.js';
import { lockPractitionerSchedule } from './appointment-lock.js';
import { toAppointmentEntity, type AppointmentRow } from './appointment.mapper.js';

type OrmClient = Pick<TransactionContext, 'orm'>;
type Contact = { name: string | null; phone: string | null };

const APPOINTMENT_STATUSES: readonly string[] = [
  'SCHEDULED',
  'CONFIRMED',
  'WAITING_ROOM',
  'IN_PROGRESS',
  'COMPLETED',
  'NO_SHOW',
  'CANCELED',
] satisfies AppointmentStatus[];

function contactOf(row: {
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
}): Contact {
  return {
    name: `${row.firstName ?? ''} ${row.lastName ?? ''}`.trim() || null,
    phone: row.phone?.trim() || null,
  };
}

function contactsById(
  rows: readonly {
    id: string;
    firstName: string | null;
    lastName: string | null;
    phone: string | null;
  }[],
): Map<string, Contact> {
  return new Map(rows.map((row) => [row.id, contactOf(row)]));
}

/**
 * ¿Hay otra cita no cancelada del profesional que se cruce con el rango?
 * Rango semiabierto: una cita que termina justo cuando empieza otra no solapa.
 * Usa `appointment_practitioner_start_idx` (organización, profesional, inicio).
 */
async function overlaps(
  client: OrmClient,
  params: CheckOverlapParams & { practitionerMembershipId: string },
): Promise<boolean> {
  let query = client.orm.dentistry.Appointment.where({
    organizationId: params.organizationId,
    practitionerMembershipId: params.practitionerMembershipId,
  }).where((appointment) =>
    appointment.scheduledStartAt.lt(params.scheduledEndAt),
  )
    .where((appointment) => appointment.scheduledEndAt.gt(params.scheduledStartAt))
    .where((appointment) => appointment.status.neq('CANCELED'));
  const excluded = params.excludeAppointmentId;
  if (excluded) {
    query = query.where((appointment) => appointment.id.neq(excluded));
  }
  return (await query.first()) !== null;
}

@Injectable()
export class PrismaAppointmentRepository extends AppointmentRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly timeZones: TimeZoneResolver,
  ) {
    super();
  }

  /**
   * Comprobación de solapamiento e inserción en la misma transacción, con la
   * agenda del profesional bloqueada (`pg_advisory_xact_lock`): de dos
   * creaciones simultáneas en el mismo horario solo una se guarda.
   */
  async create(appointment: Appointment): Promise<Appointment> {
    return this.prisma.transaction(async (tx) => {
      const practitionerMembershipId = appointment.practitionerMembershipId;
      if (practitionerMembershipId && appointment.status !== 'CANCELED') {
        await lockPractitionerSchedule(
          tx,
          appointment.organizationId,
          practitionerMembershipId,
        );
        if (
          await overlaps(tx, {
            organizationId: appointment.organizationId,
            practitionerMembershipId,
            scheduledStartAt: appointment.scheduledStartAt,
            scheduledEndAt: appointment.scheduledEndAt,
          })
        ) {
          throw AppointmentErrors.practitionerOverlap();
        }
      }
      const row = await tx.orm.dentistry.Appointment.create({
        organizationId: appointment.organizationId,
        branchId: appointment.branchId,
        patientId: appointment.patientId ?? '',
        personId: appointment.personId || undefined,
        practitionerMembershipId: practitionerMembershipId ?? null,
        treatmentId: appointment.treatmentId,
        scheduledStartAt: appointment.scheduledStartAt,
        scheduledEndAt: appointment.scheduledEndAt,
        status: appointment.status,
        reason: appointment.reason,
        notes: appointment.notes,
        createdByMembershipId: appointment.createdByMembershipId,
      });
      return toAppointmentEntity({
        ...row,
        personId: row.personId ?? appointment.personId,
        patientName: appointment.patientName ?? null,
        patientPhone: appointment.patientPhone ?? null,
        personName: appointment.personName ?? null,
        personPhone: appointment.personPhone ?? null,
      });
    });
  }

  async findById(
    id: string,
    organizationId: string,
  ): Promise<Appointment | null> {
    const row = await this.prisma.orm.dentistry.Appointment.first({
      id,
      organizationId,
    });
    if (!row) return null;
    const [withContacts] = await this.withContacts(organizationId, [row]);
    return withContacts;
  }

  /**
   * Filtros en SQL: organización, sucursales autorizadas, rango de inicio,
   * profesional, paciente y estado, con los índices
   * `appointment_branch_start_idx` y `appointment_practitioner_start_idx`.
   * Orden por inicio y como mucho `MAX_APPOINTMENT_ROWS` filas.
   */
  async findByFilters(
    filters: FindAppointmentsFilters,
  ): Promise<Appointment[]> {
    const branchIds = filters.branchId
      ? filters.authorizedBranchIds.filter((id) => id === filters.branchId)
      : [...new Set(filters.authorizedBranchIds)];
    if (branchIds.length === 0) return [];
    if (filters.status && !APPOINTMENT_STATUSES.includes(filters.status)) {
      return [];
    }

    // `date`: el día en la zona de la sucursal de cada cita. En SQL se acota
    // a la unión de esos días y el filtro exacto se aplica después.
    const zones = filters.civilDate
      ? await this.timeZones.forBranches(filters.organizationId, branchIds)
      : null;
    let from = filters.startDate;
    let to = filters.endDate;
    if (zones && filters.civilDate) {
      const civilDate = filters.civilDate;
      const days = branchIds.map((id) => {
        const zone = zones.branches.get(id) ?? zones.organization;
        return { start: startOfDayIn(civilDate, zone), end: endOfDayIn(civilDate, zone) };
      });
      if (days.some((day) => !day.start || !day.end)) return [];
      from = new Date(Math.min(...days.map((day) => day.start!.getTime())));
      to = new Date(Math.max(...days.map((day) => day.end!.getTime())));
    }

    let query = this.prisma.orm.dentistry.Appointment.where({
      organizationId: filters.organizationId,
    }).where((appointment) => appointment.branchId.in(branchIds));
    if (filters.patientId) query = query.where({ patientId: filters.patientId });
    if (filters.practitionerMembershipId) {
      query = query.where({
        practitionerMembershipId: filters.practitionerMembershipId,
      });
    }
    if (filters.status) query = query.where({ status: filters.status });
    if (from) {
      const start = from;
      query = query.where((appointment) => filters.overlaps
        ? appointment.scheduledEndAt.gt(start)
        : appointment.scheduledStartAt.gte(start));
    }
    if (to) {
      const end = to;
      query = query.where((appointment) => appointment.scheduledStartAt.lte(end));
    }
    let rows = await query
      .orderBy([
        (appointment) => appointment.scheduledStartAt.asc(),
        (appointment) => appointment.id.asc(),
      ])
      .take(MAX_APPOINTMENT_ROWS)
      .all();

    if (zones && filters.civilDate) {
      rows = rows.filter(
        (row) =>
          civilDateIn(
            row.scheduledStartAt,
            zones.branches.get(row.branchId) ?? zones.organization,
          ) === filters.civilDate,
      );
    }
    return this.withContacts(filters.organizationId, rows);
  }

  async hasOverlap(params: CheckOverlapParams): Promise<boolean> {
    const practitionerMembershipId = params.practitionerMembershipId;
    if (!practitionerMembershipId) return false;
    return overlaps(this.prisma, { ...params, practitionerMembershipId });
  }

  async referencesBelongToOrganization(
    params: AppointmentReferences,
  ): Promise<boolean> {
    const { organizationId, patientId, personId } = params;
    if (patientId) {
      const patient = await this.prisma.orm.dentistry.Patient.first({
        id: patientId,
        organizationId,
        deletedAt: null,
      });
      if (!patient) return false;
    } else if (personId) {
      const person = await this.prisma.orm.dentistry.Person.first({
        id: personId,
        organizationId,
        deletedAt: null,
      });
      if (!person) return false;
    } else {
      return false;
    }
    if (params.treatmentId) {
      const treatment = await this.prisma.orm.dentistry.Treatment.first({
        id: params.treatmentId,
        organizationId,
        patientId,
      });
      if (!treatment) return false;
    }
    return true;
  }

  /**
   * Control optimista por `rowVersion`. Reactivar una cita cancelada vuelve a
   * ocupar la agenda del profesional, así que se comprueba el solapamiento
   * con el mismo bloqueo que la creación.
   */
  async update(
    appointment: Appointment,
    organizationId: string,
  ): Promise<Appointment | null> {
    const updated = await this.prisma.transaction(async (tx) => {
      const practitionerMembershipId = appointment.practitionerMembershipId;
      if (practitionerMembershipId && appointment.status !== 'CANCELED') {
        const current = await tx.orm.dentistry.Appointment.first({
          id: appointment.id,
          organizationId,
        });
        if (current?.status === 'CANCELED') {
          await lockPractitionerSchedule(tx, organizationId, practitionerMembershipId);
          if (
            await overlaps(tx, {
              organizationId,
              practitionerMembershipId,
              scheduledStartAt: appointment.scheduledStartAt,
              scheduledEndAt: appointment.scheduledEndAt,
              excludeAppointmentId: appointment.id,
            })
          ) {
            throw AppointmentErrors.practitionerOverlap();
          }
        }
      }
      return tx.orm.dentistry.Appointment.where({
        id: appointment.id,
        organizationId,
        rowVersion: appointment.rowVersion,
      }).update({
        status: appointment.status,
        notes: appointment.notes,
        canceledAt: appointment.canceledAt,
        canceledByMembershipId: appointment.canceledByMembershipId,
        cancellationReason: appointment.cancellationReason,
        updatedByMembershipId: appointment.updatedByMembershipId,
        rowVersion: appointment.rowVersion + 1,
      });
    });
    if (!updated)
      throw new ConflictException(
        'La cita cambió; vuelva a cargarla antes de actualizarla.',
      );
    return this.findById(appointment.id, organizationId);
  }

  async updateDetails(
    appointment: Appointment,
    details: AppointmentModification,
    actor: { userId: string; membershipId: string },
  ): Promise<Appointment> {
    const { id, organizationId, branchId, rowVersion } = appointment;
    const { practitionerMembershipId, scheduledStartAt, scheduledEndAt } = details;
    const scheduleChanged = appointment.scheduledStartAt.getTime() !== scheduledStartAt.getTime() ||
      appointment.scheduledEndAt.getTime() !== scheduledEndAt.getTime();
    const practitionerChanged = appointment.practitionerMembershipId !== practitionerMembershipId;
    const saved = await this.prisma.transaction(async (tx) => {
      if (practitionerMembershipId && (scheduleChanged || practitionerChanged)) {
        await lockPractitionerSchedule(tx, organizationId, practitionerMembershipId);
        if (await overlaps(tx, { organizationId, practitionerMembershipId, scheduledStartAt, scheduledEndAt, excludeAppointmentId: id })) {
          throw AppointmentErrors.practitionerOverlap();
        }
      }
      const updated = await tx.orm.dentistry.Appointment.where({ id, organizationId, branchId, rowVersion })
        .update({ ...details, updatedByMembershipId: actor.membershipId, rowVersion: rowVersion + 1 });
      if (!updated) throw AppointmentErrors.concurrentChange();
      await writeAuditLog(tx, {
        organizationId, branchId, actorMembershipId: actor.membershipId, userId: actor.userId,
        action: 'APPOINTMENT_DETAILS_UPDATED', resource: 'Appointment', resourceId: id,
        metadata: {
          previousPractitionerMembershipId: appointment.practitionerMembershipId,
          practitionerMembershipId,
          scheduleChanged,
          reasonChanged: appointment.reason !== details.reason,
        },
      });
      return updated;
    });
    return toAppointmentEntity({
      ...saved,
      patientName: appointment.patientName, patientPhone: appointment.patientPhone,
      personName: appointment.personName, personPhone: appointment.personPhone,
    });
  }

  /** Nombre y teléfono del paciente o persona: solo los ids presentes, en lote. */
  private async withContacts(
    organizationId: string,
    rows: readonly AppointmentRow[],
  ): Promise<Appointment[]> {
    const patientIds = [
      ...new Set(rows.map((row) => row.patientId).filter((id) => !!id)),
    ];
    const personIds = [
      ...new Set(
        rows
          .map((row) => row.personId)
          .filter((id): id is string => typeof id === 'string' && id !== ''),
      ),
    ];
    const [patientContacts, personContacts] = await Promise.all([
      patientIds.length
        ? this.prisma.orm.dentistry.Patient.where({ organizationId })
            .where((patient) => patient.id.in(patientIds))
            .all()
            .then(contactsById)
        : new Map<string, Contact>(),
      personIds.length
        ? this.prisma.orm.dentistry.Person.where({ organizationId })
            .where((person) => person.id.in(personIds))
            .all()
            .then(contactsById)
        : new Map<string, Contact>(),
    ]);
    return rows.map((row) => {
      const patient = row.patientId ? patientContacts.get(row.patientId) : undefined;
      const person = row.personId ? personContacts.get(row.personId) : undefined;
      return toAppointmentEntity({
        ...row,
        patientName: patient?.name ?? null,
        patientPhone: patient?.phone ?? null,
        personName: person?.name ?? null,
        personPhone: person?.phone ?? null,
      });
    });
  }
}
