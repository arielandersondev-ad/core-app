import {
  CLOSED_TREATMENT_STATUSES,
  type TreatmentStatus,
} from '../domain/entities/treatment.entity.js';
import type { PlanChange } from '../domain/treatment-plan.js';
import { TreatmentErrors } from '../application/treatment.errors.js';
import {
  ConflictException,
  NotFoundException,
  Injectable,
} from '@nestjs/common';
import type { TransactionContext } from '../../../common/infrastructure/prisma-tx.js';
import { PrismaService } from '../../../common/infrastructure/prisma.service.js';
import {
  createPaginatedResult,
  DEFAULT_PAGE,
  DEFAULT_PAGE_SIZE,
  type PaginatedResult,
} from '../../../common/pagination/pagination.js';
import type { TreatmentWithBalance } from '../domain/entities/treatment.entity.js';
import {
  TreatmentRepository,
  type FindTreatmentsFilters,
  type TreatmentChange,
  type TreatmentCreateData,
  type TreatmentScope,
} from '../domain/repositories/treatment.repository.js';
import { lockTreatmentBalance } from './treatment-lock.js';
import {
  sumPaidByTreatment,
  toTreatmentEntity,
  withBalance,
  type TreatmentRow,
} from './treatment.mapper.js';

type Client = Pick<TransactionContext, 'orm'>;

@Injectable()
export class PrismaTreatmentRepository extends TreatmentRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async plan(scope: TreatmentScope, treatmentId: string, change?: PlanChange) {
    return this.prisma.transaction(async (tx) => {
      if (change) await lockTreatmentBalance(tx, treatmentId);
      const { Treatment, TreatmentProcedure, QuotationItem } = tx.orm.dentistry;
      const treatment = await Treatment.first({ ...scope, id: treatmentId });
      if (!treatment?.quotationId) throw TreatmentErrors.treatmentNotFound();
      if (
        change &&
        CLOSED_TREATMENT_STATUSES.includes(treatment.status as TreatmentStatus)
      ) {
        throw TreatmentErrors.closed();
      }
      const where = { ...scope, treatmentId };
      const rows = await TreatmentProcedure.where(where)
        .orderBy((step) => step.position.asc())
        .all();
      if (change?.kind === 'add') {
        const { step, actorMembershipId } = change;
        const item = await QuotationItem.first({
          organizationId: scope.organizationId,
          quotationId: treatment.quotationId,
          id: step.quotationItemId,
        });
        if (!item)
          throw new NotFoundException(
            'Servicio no encontrado en la cotización del tratamiento.',
          );
        const existing = rows.find((row) => row.id === step.id);
        if (existing) {
          if (
            existing.createdByMembershipId !== actorMembershipId ||
            Object.entries(step).some(
              ([key, value]) => existing[key as keyof typeof step] !== value,
            )
          ) {
            throw new ConflictException(
              'Ya existe otro paso con ese identificador.',
            );
          }
        } else {
          rows.push(
            await TreatmentProcedure.create({
              ...where,
              ...step,
              createdByMembershipId: actorMembershipId,
              position: (rows.at(-1)?.position ?? -1) + 1,
            }),
          );
        }
      }
      if (change?.kind === 'cancel') {
        const index = rows.findIndex(
          (row) => row.id === change.id && row.quotationItemId,
        );
        if (index === -1)
          throw new NotFoundException('Paso no encontrado en el plan.');
        const row = rows[index];
        const updated = await TreatmentProcedure.where({
          ...where,
          id: row.id,
          status: 'PLANNED',
          rowVersion: row.rowVersion,
        }).update({
          status: 'CANCELED',
          rowVersion: row.rowVersion + 1,
          updatedByMembershipId: change.actorMembershipId,
        });
        if (!updated)
          throw new ConflictException(
            'Solo se pueden cancelar pasos pendientes. Actualiza el plan.',
          );
        rows[index] = updated;
      }
      return rows.flatMap(
        ({
          id,
          quotationItemId,
          targetType,
          toothNumber,
          targetDescription,
          description,
          status,
        }) =>
          quotationItemId
            ? [
                {
                  id,
                  quotationItemId,
                  targetType,
                  toothNumber,
                  targetDescription,
                  description,
                  status,
                },
              ]
            : [],
      );
    });
  }

  async findPage(
    filters: FindTreatmentsFilters,
  ): Promise<PaginatedResult<TreatmentWithBalance>> {
    const page = Math.max(1, filters.page ?? DEFAULT_PAGE);
    const pageSize = Math.max(1, filters.pageSize ?? DEFAULT_PAGE_SIZE);

    let query = this.prisma.orm.dentistry.Treatment.where({
      organizationId: filters.organizationId,
      patientId: filters.patientId,
    });
    if (filters.status) query = query.where({ status: filters.status });

    const { totalItems } = await query.aggregate((aggregate) => ({
      totalItems: aggregate.count(),
    }));
    const rows = await query
      .orderBy([
        (treatment) => treatment.createdAt.desc(),
        (treatment) => treatment.id.desc(),
      ])
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .all();

    return createPaginatedResult(
      await this.hydrate(this.prisma, filters.organizationId, rows),
      { page, pageSize, limit: pageSize },
      totalItems,
    );
  }

  async findById(
    scope: TreatmentScope,
    id: string,
  ): Promise<TreatmentWithBalance | null> {
    const row = await this.prisma.orm.dentistry.Treatment.first({
      id,
      organizationId: scope.organizationId,
      patientId: scope.patientId,
    });
    if (!row) return null;
    const [treatment] = await this.hydrate(this.prisma, scope.organizationId, [
      row,
    ]);
    return treatment;
  }

  async create(data: TreatmentCreateData): Promise<TreatmentWithBalance> {
    const row = await this.prisma.orm.dentistry.Treatment.create({
      organizationId: data.organizationId,
      patientId: data.patientId,
      title: data.title,
      practitionerMembershipId: data.practitionerMembershipId,
      status: 'PROPOSED',
      estimatedSessions: data.estimatedSessions,
      agreedPriceMinor: data.agreedPriceMinor,
      currency: data.currency,
      diagnosisSummary: data.diagnosisSummary,
      notes: data.notes,
      createdByMembershipId: data.createdByMembershipId,
    });
    const [treatment] = await this.hydrate(this.prisma, data.organizationId, [
      row,
    ]);
    return treatment;
  }

  async update(
    scope: TreatmentScope,
    id: string,
    decide: (current: TreatmentWithBalance) => TreatmentChange,
  ): Promise<TreatmentWithBalance | null> {
    return this.prisma.transaction(async (tx) => {
      await lockTreatmentBalance(tx, id);
      const where = {
        id,
        organizationId: scope.organizationId,
        patientId: scope.patientId,
      };
      const row = await tx.orm.dentistry.Treatment.first(where);
      if (!row) return null;
      const [current] = await this.hydrate(tx, scope.organizationId, [row]);

      const change = decide(current);
      const saved = await tx.orm.dentistry.Treatment.where(where).update(
        definedOnly(change),
      );
      if (!saved) return null;
      const [updated] = await this.hydrate(tx, scope.organizationId, [saved]);
      return updated;
    });
  }

  /** Añade el dinero recibido (pagos COMPLETED) a cada fila. */
  private async hydrate(
    client: Client,
    organizationId: string,
    rows: TreatmentRow[],
  ): Promise<TreatmentWithBalance[]> {
    if (rows.length === 0) return [];
    const treatmentIds = rows.map((row) => row.id);
    const payments = await client.orm.dentistry.Payment.where({
      organizationId,
      status: 'COMPLETED',
    })
      .where((payment) => payment.treatmentId.in(treatmentIds))
      .all();

    const paid = sumPaidByTreatment(payments);
    return rows.map((row) =>
      withBalance(toTreatmentEntity(row), paid.get(row.id) ?? 0),
    );
  }
}

/** Quita las claves `undefined`: significan "sin cambio", no "poner a null". */
function definedOnly(change: TreatmentChange): TreatmentChange {
  return Object.fromEntries(
    Object.entries(change).filter(([, value]) => value !== undefined),
  ) as TreatmentChange;
}
