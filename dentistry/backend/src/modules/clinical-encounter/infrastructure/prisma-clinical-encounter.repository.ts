import { BadRequestException, Injectable } from '@nestjs/common';
import { and, or } from '@prisma/orm-postgres/orm-client';
import { hasPostgresCode } from '../../../common/infrastructure/postgres-error.js';
import { PrismaService } from '../../../common/infrastructure/prisma.service.js';
import type { TransactionContext } from '../../../common/infrastructure/prisma-tx.js';
import {
  createPaginatedResult,
  DEFAULT_PAGE,
  DEFAULT_PAGE_SIZE,
  type PaginatedResult,
} from '../../../common/pagination/pagination.js';
import { PlanEntitlementsReader } from '../../auth/application/ports/plan-entitlements.reader.js';
import { isModuleEnabled } from '../../auth/application/contracts/plan-entitlements.js';
import { recordEncounterRevision } from '../../odontogram/encounter-revision.js';
import { lockEncounterPayment } from '../../payment/infrastructure/payment-lock.js';
import { reserveQuotedSteps, syncQuotedSteps } from './quoted-procedures.js';
import { ClinicalErrors } from '../application/clinical-encounter.errors.js';
import type {
  ClinicalEncounter,
  ClinicalEncounterProcedure,
} from '../domain/entities/clinical-encounter.entity.js';
import {
  nextAppointmentStatus,
  type AppointmentStatusSync,
} from '../domain/appointment-sync.js';
import {
  ClinicalEncounterRepository,
  type AppointmentReference,
  type ClinicalEncounterCreateData,
  type EncounterReferenceData,
  type EncounterScope,
  type EncounterTransition,
  type FindEncountersFilters,
  type ProcedureCreateData,
  type TreatmentProcedureReference,
} from '../domain/repositories/clinical-encounter.repository.js';
import {
  toEncounterEntity,
  toProcedureEntity,
  type ClinicalEncounterProcedureRow,
  type ClinicalEncounterRow,
  type EncounterNames,
} from './clinical-encounter.mapper.js';

const OPEN_TREATMENT_STATUSES = ['PROPOSED', 'ACCEPTED', 'IN_PROGRESS', 'ON_HOLD'];
const OPEN_TREATMENT_PROCEDURE_STATUSES = ['PLANNED', 'IN_PROGRESS'];
const LINKABLE_APPOINTMENT_STATUSES_EXCLUDED = new Set(['CANCELED', 'NO_SHOW']);

@Injectable()
export class PrismaClinicalEncounterRepository extends ClinicalEncounterRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly plans: PlanEntitlementsReader,
  ) {
    super();
  }

  private async canRecordRevision(organizationId: string, userId?: string) {
    if (!userId) return false;
    const plan = await this.plans.read(organizationId);
    return !!plan && isModuleEnabled(plan, 'odontogram');
  }

  private async servicesFor(organizationId: string) {
    const plan = await this.plans.read(organizationId);
    if (!plan || !isModuleEnabled(plan, 'services')) return [];
    return this.prisma.orm.dentistry.DentalService.where({ organizationId, isActive: true })
      .orderBy((service) => service.name.asc())
      .select('id', 'name', 'defaultIntervention')
      .all();
  }

  private async checkServices(organizationId: string, procedures: ProcedureCreateData[]) {
    if (!procedures.some((row) => row.serviceId)) return;
    const services = await this.servicesFor(organizationId);
    for (const row of procedures) {
      if (!row.serviceId) continue;
      const service = services.find((item) => item.id === row.serviceId);
      if (!service) throw new BadRequestException('Servicio no disponible.');
    }
  }

  async findPage(
    filters: FindEncountersFilters,
  ): Promise<PaginatedResult<ClinicalEncounter>> {
    const page = Math.max(1, filters.page ?? DEFAULT_PAGE);
    const pageSize = Math.max(1, filters.pageSize ?? DEFAULT_PAGE_SIZE);
    const pagination = { page, pageSize, limit: pageSize };
    if (filters.authorizedBranchIds.length === 0) {
      return createPaginatedResult([], pagination, 0);
    }

    let query = this.prisma.orm.dentistry.ClinicalEncounter.where({
      organizationId: filters.organizationId,
      patientId: filters.patientId,
    }).where((encounter) =>
      encounter.branchId.in(filters.authorizedBranchIds),
    );
    if (filters.status) query = query.where({ status: filters.status });
    if (filters.practitionerMembershipId) {
      query = query.where({
        practitionerMembershipId: filters.practitionerMembershipId,
      });
    }
    if (filters.appointmentId) {
      query = query.where({ appointmentId: filters.appointmentId });
    }
    const { toothNumber } = filters;
    if (toothNumber) {
      query = query.where((encounter) =>
        encounter.procedures.some((procedure) =>
          and(procedure.targetType.eq('TOOTH'), procedure.toothNumber.eq(toothNumber)),
        ),
      );
    }
    if (filters.search) {
      // Escapa comodines SQL para que la búsqueda sea una subcadena literal.
      const pattern = '%' + filters.search.replace(/[\\%_]/g, '\\$&') + '%';
      query = query.where((encounter) =>
        or(
          encounter.chiefComplaint.ilike(pattern),
          encounter.examinationSummary.ilike(pattern),
          encounter.diagnosisSummary.ilike(pattern),
          encounter.procedureSummary.ilike(pattern),
          encounter.notes.ilike(pattern),
          encounter.procedures.some((procedure) =>
            procedure.description.ilike(pattern),
          ),
        ),
      );
    }

    const { totalItems } = await query.aggregate((aggregate) => ({
      totalItems: aggregate.count(),
    }));
    const rows = await query
      .orderBy([
        (encounter) => encounter.startedAt.desc(),
        (encounter) => encounter.id.desc(),
      ])
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .all();

    return createPaginatedResult(
      await this.hydrate(filters.organizationId, rows),
      pagination,
      totalItems,
    );
  }

  async findById(
    scope: EncounterScope,
    id: string,
  ): Promise<ClinicalEncounter | null> {
    const row = await this.prisma.orm.dentistry.ClinicalEncounter.first({
      id,
      organizationId: scope.organizationId,
      patientId: scope.patientId,
    });
    if (!row) return null;
    const [encounter] = await this.hydrate(scope.organizationId, [row]);
    return encounter;
  }

  async create(
    data: ClinicalEncounterCreateData,
    appointmentSync?: AppointmentStatusSync | null,
  ): Promise<ClinicalEncounter> {
    const row = await this.prisma
      .transaction(async (tx) => {
        const encounter = await tx.orm.dentistry.ClinicalEncounter.create({
          ...encounterInsert(data),
          status: 'IN_PROGRESS',
        });
        await syncAppointmentStatus(
          tx,
          data,
          appointmentSync,
          data.createdByMembershipId,
        );
        return encounter;
      })
      .catch(rethrowAppointmentTaken);
    const [encounter] = await this.hydrate(data.organizationId, [row]);
    return encounter;
  }

  async createCompletedWithProcedures(
    data: ClinicalEncounterCreateData,
    procedures: ProcedureCreateData[],
    appointmentSync?: AppointmentStatusSync | null,
    odontogramUserId?: string,
  ): Promise<ClinicalEncounter> {
    await this.checkServices(data.organizationId, procedures);
    const record = await this.canRecordRevision(data.organizationId, odontogramUserId);
    const row = await this.prisma
      .transaction(async (tx) => {
        const encounter = await tx.orm.dentistry.ClinicalEncounter.create({
          ...encounterInsert(data),
          status: 'COMPLETED',
          endedAt: data.startedAt,
          completedAt: new Date(),
          completedByMembershipId: data.createdByMembershipId,
        });
        for (const procedure of procedures) {
          await tx.orm.dentistry.ClinicalEncounterProcedure.create(
            procedureInsert(data, encounter.id, procedure, data.createdByMembershipId),
          );
        }
        if (record && odontogramUserId) await recordEncounterRevision(tx, encounter, odontogramUserId);
        await syncAppointmentStatus(
          tx,
          data,
          appointmentSync,
          data.createdByMembershipId,
        );
        return encounter;
      })
      .catch(rethrowAppointmentTaken);
    const [encounter] = await this.hydrate(data.organizationId, [row]);
    return encounter;
  }

  async transition(
    scope: EncounterScope,
    id: string,
    expectedRowVersion: number,
    change: EncounterTransition,
    appointmentSync?: AppointmentStatusSync | null,
    odontogramUserId?: string,
  ): Promise<ClinicalEncounter | null> {
    const record = await this.canRecordRevision(scope.organizationId, odontogramUserId);
    const row = await this.prisma.transaction(async (tx) => {
      const updated = await tx.orm.dentistry.ClinicalEncounter.where({
        id,
        organizationId: scope.organizationId,
        patientId: scope.patientId,
        rowVersion: expectedRowVersion,
      }).update({ ...change, rowVersion: expectedRowVersion + 1 });
      if (!updated) return null;
      await syncQuotedSteps(tx, scope, id, 'COMPLETED', change.updatedByMembershipId);
      if (record && odontogramUserId) await recordEncounterRevision(tx, updated, odontogramUserId);
      await syncAppointmentStatus(
        tx,
        scope,
        appointmentSync,
        change.updatedByMembershipId,
      );
      return updated;
    });
    if (!row) return null;
    const [encounter] = await this.hydrate(scope.organizationId, [row]);
    return encounter;
  }

  async voidUnpaid(
    scope: EncounterScope,
    id: string,
    expectedRowVersion: number,
    change: EncounterTransition,
  ): Promise<ClinicalEncounter | null> {
    const row = await this.prisma.transaction(async (tx) => {
      // Mismo bloqueo que el cobro: o el pago entra antes y esta anulación lo
      // ve, o la anulación entra antes y el cobro verá la atención anulada.
      await lockEncounterPayment(tx, id);
      const payment = await tx.orm.dentistry.Payment.first({
        organizationId: scope.organizationId,
        patientId: scope.patientId,
        clinicalEncounterId: id,
        status: 'COMPLETED',
      });
      if (payment) throw ClinicalErrors.hasPayment();
      const updated = await tx.orm.dentistry.ClinicalEncounter.where({
        id,
        organizationId: scope.organizationId,
        patientId: scope.patientId,
        rowVersion: expectedRowVersion,
      }).update({ ...change, rowVersion: expectedRowVersion + 1 });
      if (updated) await syncQuotedSteps(tx, scope, id, 'PLANNED', change.updatedByMembershipId);
      return updated;
    });
    if (!row) return null;
    const [encounter] = await this.hydrate(scope.organizationId, [row]);
    return encounter;
  }

  async addProcedures(
    scope: EncounterScope,
    encounterId: string,
    expectedRowVersion: number,
    procedures: ProcedureCreateData[],
    actorMembershipId: string,
  ): Promise<ClinicalEncounterProcedure[] | null> {
    await this.checkServices(scope.organizationId, procedures);
    return this.prisma.transaction(async (tx) => {
      // Subir la versión bajo la condición IN_PROGRESS serializa el lote con
      // completar/anular: si la atención cambió, no se inserta nada.
      const locked = await tx.orm.dentistry.ClinicalEncounter.where({
        id: encounterId,
        organizationId: scope.organizationId,
        patientId: scope.patientId,
        status: 'IN_PROGRESS',
        rowVersion: expectedRowVersion,
      }).update({
        rowVersion: expectedRowVersion + 1,
        updatedByMembershipId: actorMembershipId,
      });
      if (!locked) return null;
      await reserveQuotedSteps(tx, scope, locked.treatmentId, procedures, actorMembershipId);

      const created: ClinicalEncounterProcedure[] = [];
      for (const procedure of procedures) {
        const row = await tx.orm.dentistry.ClinicalEncounterProcedure.create(
          procedureInsert(scope, encounterId, procedure, actorMembershipId),
        );
        created.push(toProcedureEntity(row));
      }
      return created;
    });
  }

  async findAppointment(
    scope: EncounterScope,
    appointmentId: string,
  ): Promise<AppointmentReference | null> {
    const row = await this.prisma.orm.dentistry.Appointment.first({
      id: appointmentId,
      organizationId: scope.organizationId,
      patientId: scope.patientId,
    });
    return row
      ? { id: row.id, branchId: row.branchId, status: row.status }
      : null;
  }

  async treatmentExists(
    scope: EncounterScope,
    treatmentId: string,
  ): Promise<boolean> {
    const row = await this.prisma.orm.dentistry.Treatment.first({
      id: treatmentId,
      organizationId: scope.organizationId,
      patientId: scope.patientId,
    });
    return row !== null;
  }

  async findTreatmentProcedures(
    scope: EncounterScope,
    ids: string[],
  ): Promise<TreatmentProcedureReference[]> {
    const rows = await this.prisma.orm.dentistry.TreatmentProcedure.where({
      organizationId: scope.organizationId,
      patientId: scope.patientId,
    })
      .where((procedure) => procedure.id.in(ids))
      .all();
    return rows.map((row) => ({
      id: row.id,
      treatmentId: row.treatmentId,
      status: row.status,
    }));
  }

  async getReferenceData(
    scope: EncounterScope & {
      authorizedBranchIds: string[];
      membershipId: string;
    },
  ): Promise<EncounterReferenceData> {
    const where = {
      organizationId: scope.organizationId,
      patientId: scope.patientId,
    };
    const [branches, memberships, appointments, linked, treatments, services] =
      await Promise.all([
        this.findBranches(scope.organizationId, scope.authorizedBranchIds),
        this.resolveMembershipNames(scope.organizationId, [scope.membershipId]),
        this.prisma.orm.dentistry.Appointment.where(where)
          .orderBy((appointment) => appointment.scheduledStartAt.desc())
          .all(),
        this.prisma.orm.dentistry.ClinicalEncounter.where(where)
          .select('appointmentId')
          .all(),
        this.prisma.orm.dentistry.Treatment.where(where)
          .where((treatment) => treatment.status.in(OPEN_TREATMENT_STATUSES))
          .orderBy((treatment) => treatment.createdAt.desc())
          .all(),
        this.servicesFor(scope.organizationId),
      ]);

    const treatmentIds = treatments.map((treatment) => treatment.id);
    const plannedProcedures =
      treatmentIds.length === 0
        ? []
        : await this.prisma.orm.dentistry.TreatmentProcedure.where(where)
            .where((procedure) =>
              procedure.treatmentId.in(treatmentIds),
            )
            .where((procedure) =>
              procedure.status.in(OPEN_TREATMENT_PROCEDURE_STATUSES),
            )
            .orderBy([
              (procedure) => procedure.treatmentId.asc(),
              (procedure) => procedure.position.asc(),
            ])
            .all();

    const itemIds = plannedProcedures.flatMap((step) => step.quotationItemId ? [step.quotationItemId] : []);
    const items = itemIds.length && services.length
      ? await this.prisma.orm.dentistry.QuotationItem.where({ organizationId: scope.organizationId })
          .where((item) => item.id.in(itemIds)).select('id', 'serviceId').all()
      : [];
    const serviceByItem = new Map(items.map((item) => [item.id, item.serviceId]));
    const branchById = new Map(branches.map((branch) => [branch.id, branch]));
    const linkedAppointmentIds = new Set(
      linked.map((row) => row.appointmentId).filter(Boolean),
    );

    return {
      services: services.map(({ id, name, defaultIntervention }) => ({ id, label: name, defaultIntervention })),
      branches: branches.map((branch) => ({
        id: branch.id,
        label: branch.name,
      })),
      practitioners: [
        {
          id: scope.membershipId,
          label: memberships.get(scope.membershipId) ?? 'Profesional en sesión',
        },
      ],
      appointments: appointments
        .filter(
          (appointment) =>
            branchById.has(appointment.branchId) &&
            !LINKABLE_APPOINTMENT_STATUSES_EXCLUDED.has(appointment.status) &&
            !linkedAppointmentIds.has(appointment.id),
        )
        .map((appointment) => ({
          id: appointment.id,
          ...(appointment.treatmentId
            ? { treatmentId: appointment.treatmentId }
            : {}),
          label: [
            formatInstant(
              appointment.scheduledStartAt,
              branchById.get(appointment.branchId)?.timezone,
            ),
            appointment.reason?.trim(),
          ]
            .filter(Boolean)
            .join(' · '),
        })),
      treatments: treatments.map((treatment) => ({
        id: treatment.id,
        label:
          treatment.title?.trim() ||
          treatment.diagnosisSummary?.trim() ||
          treatment.notes?.trim() ||
          'Tratamiento sin descripción',
      })),
      treatmentProcedures: plannedProcedures
        .filter((step) => !step.quotationItemId || step.status === 'PLANNED')
        .map((step) => {
          const serviceId = step.quotationItemId && serviceByItem.get(step.quotationItemId);
          const target = step.toothNumber ? `pieza ${step.toothNumber}` : step.targetDescription;
          return {
            id: step.id,
            treatmentId: step.treatmentId,
            label: target ? `${step.description} · ${target}` : step.description,
            ...(step.quotationItemId && {
              plannedTarget: {
                targetType: step.targetType,
                toothNumber: step.toothNumber,
                targetDescription: step.targetDescription,
                description: step.description,
                ...(serviceId && services.some((s) => s.id === serviceId) && { serviceId }),
              },
            }),
          };
        }),
    };
  }

  /** Añade procedimientos y nombres de presentación a las filas de atención. */
  private async hydrate(
    organizationId: string,
    rows: ClinicalEncounterRow[],
  ): Promise<ClinicalEncounter[]> {
    if (rows.length === 0) return [];
    const encounterIds = rows.map((row) => row.id);
    const membershipIds = rows.flatMap((row) =>
      row.completedByMembershipId
        ? [row.practitionerMembershipId, row.completedByMembershipId]
        : [row.practitionerMembershipId],
    );
    const [procedureRows, branches, memberships] = await Promise.all([
      this.prisma.orm.dentistry.ClinicalEncounterProcedure.where({
        organizationId,
      })
        .where((procedure) => procedure.clinicalEncounterId.in(encounterIds))
        .orderBy([
          (procedure) => procedure.createdAt.asc(),
          (procedure) => procedure.id.asc(),
        ])
        .all(),
      this.findBranches(
        organizationId,
        rows.map((row) => row.branchId),
      ),
      this.resolveMembershipNames(organizationId, membershipIds),
    ]);

    const proceduresByEncounter = new Map<
      string,
      ClinicalEncounterProcedureRow[]
    >();
    for (const procedure of procedureRows) {
      const list = proceduresByEncounter.get(procedure.clinicalEncounterId) ?? [];
      list.push(procedure);
      proceduresByEncounter.set(procedure.clinicalEncounterId, list);
    }
    const names: EncounterNames = {
      branches: new Map(branches.map((branch) => [branch.id, branch.name])),
      memberships,
    };
    return rows.map((row) =>
      toEncounterEntity(row, proceduresByEncounter.get(row.id) ?? [], names),
    );
  }

  private async findBranches(
    organizationId: string,
    ids: string[],
  ): Promise<{ id: string; name: string; timezone: string }[]> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return [];
    const rows = await this.prisma.orm.core.Branch.where({
      organizationId,
      deletedAt: null,
    })
      .where((branch) => branch.id.in(unique))
      .orderBy((branch) => branch.name.asc())
      .all();
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      timezone: row.timezone,
    }));
  }

  /** membershipId → "Nombre Apellido" del usuario global de Core. */
  private async resolveMembershipNames(
    organizationId: string,
    ids: string[],
  ): Promise<Map<string, string>> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return new Map();
    const memberships = await this.prisma.orm.core.OrganizationMembership.where(
      { organizationId },
    )
      .where((membership) => membership.id.in(unique))
      .all();
    const userIds = [...new Set(memberships.map((row) => row.userId))];
    if (userIds.length === 0) return new Map();
    const users = await this.prisma.orm.core.User.where((user) =>
      user.id.in(userIds),
    ).all();
    const userNames = new Map(
      users.map((user) => [
        user.id,
        `${user.firstName} ${user.lastName}`.trim(),
      ]),
    );
    const names = new Map<string, string>();
    for (const membership of memberships) {
      const name = userNames.get(membership.userId);
      if (name) names.set(membership.id, name);
    }
    return names;
  }
}

function encounterInsert(data: ClinicalEncounterCreateData) {
  return {
    organizationId: data.organizationId,
    patientId: data.patientId,
    branchId: data.branchId,
    practitionerMembershipId: data.practitionerMembershipId,
    appointmentId: data.appointmentId,
    treatmentId: data.treatmentId,
    startedAt: data.startedAt,
    chiefComplaint: data.chiefComplaint,
    examinationSummary: data.examinationSummary,
    diagnosisSummary: data.diagnosisSummary,
    procedureSummary: data.procedureSummary,
    progressNotes: data.progressNotes,
    patientInstructions: data.patientInstructions,
    notes: data.notes,
    createdByMembershipId: data.createdByMembershipId,
  };
}

function procedureInsert(
  scope: EncounterScope,
  clinicalEncounterId: string,
  procedure: ProcedureCreateData,
  actorMembershipId: string,
) {
  return {
    organizationId: scope.organizationId,
    patientId: scope.patientId,
    clinicalEncounterId,
    treatmentProcedureId: procedure.treatmentProcedureId,
    targetType: procedure.targetType,
    toothNumber: procedure.toothNumber,
    serviceId: procedure.serviceId,
    finding: procedure.finding,
    intervention: procedure.intervention,
    surfaces: procedure.surfaces ?? undefined,
    targetDescription: procedure.targetDescription,
    description: procedure.description,
    priceMinor: procedure.priceMinor,
    currency: procedure.currency,
    status: 'RECORDED' as const,
    createdByMembershipId: actorMembershipId,
  };
}

/**
 * Avanza el estado de la cita dentro de la transacción de la atención. Si la
 * cita ya no está en un estado desde el que se avanza, queda como está; si
 * cambió de versión entretanto, se revierte todo con 409.
 */
async function syncAppointmentStatus(
  tx: TransactionContext,
  scope: EncounterScope,
  sync: AppointmentStatusSync | null | undefined,
  actorMembershipId: string,
): Promise<void> {
  if (!sync) return;
  const where = {
    id: sync.appointmentId,
    organizationId: scope.organizationId,
    patientId: scope.patientId,
  };
  const appointment = await tx.orm.dentistry.Appointment.first(where);
  if (!appointment) return;
  const status = nextAppointmentStatus(sync, appointment.status);
  if (!status) return;
  const updated = await tx.orm.dentistry.Appointment.where({
    ...where,
    rowVersion: appointment.rowVersion,
  }).update({
    status,
    updatedByMembershipId: actorMembershipId,
    rowVersion: appointment.rowVersion + 1,
  });
  if (!updated) throw ClinicalErrors.appointmentChanged();
}

/** `appointmentId` es único: una cita admite una sola atención. */
function rethrowAppointmentTaken(error: unknown): never {
  if (hasPostgresCode(error, '23505')) throw ClinicalErrors.appointmentTaken();
  throw error;
}

function formatInstant(value: Date, timeZone: string | undefined): string {
  try {
    return new Intl.DateTimeFormat('es', {
      dateStyle: 'short',
      timeStyle: 'short',
      timeZone,
    }).format(value);
  } catch {
    return value.toISOString();
  }
}
