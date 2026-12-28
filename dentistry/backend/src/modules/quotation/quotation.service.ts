import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../common/infrastructure/prisma.service.js';
import type { TransactionContext } from '../../common/infrastructure/prisma-tx.js';
import { parseCivilDate } from '../../common/validation/civil-date.js';
import { db } from '../../prisma/db.js';
import type { DentistryPrincipal } from '../auth/application/contracts/dentistry-principal.js';
import { isModuleEnabled } from '../auth/application/contracts/plan-entitlements.js';
import { PlanEntitlementsReader } from '../auth/application/ports/plan-entitlements.reader.js';
import {
  normalizeTitle,
  assertValidBudget,
} from '../treatment/application/treatment-rules.js';
import type { DraftDto, ConvertQuotationDto } from './quotation.dto.js';
import {
  assertTransition,
  priceDraft,
  type Destination,
} from './quotation-rules.js';

function stale() {
  return new ConflictException(
    'Esta cotización cambió. Vuelve a abrirla para continuar.',
  );
}

@Injectable()
export class QuotationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly plans: PlanEntitlementsReader,
  ) {}

  async list(organizationId: string) {
    const rows = await this.prisma.orm.dentistry.Quotation.where({
      organizationId,
    })
      .orderBy((row) => row.createdAt.desc())
      .select(
        'id',
        'number',
        'title',
        'patientName',
        'status',
        'currency',
        'totalMinor',
        'createdAt',
        'issuedAt',
        'convertedAt',
        'validUntilDate',
        'rowVersion',
      )
      .all();
    return rows.map(presentQuotation);
  }

  async get(organizationId: string, id: string) {
    const quote = await this.prisma.orm.dentistry.Quotation.where({
      organizationId,
      id,
    })
      .include('items', (items) => items.orderBy((item) => item.position.asc()))
      .first();
    if (!quote) throw new NotFoundException('Cotización no encontrada.');
    return presentQuotation(quote);
  }

  async document(organizationId: string, id: string) {
    const quote = await this.prisma.orm.dentistry.Quotation.first({
      organizationId,
      id,
    });
    if (!quote) throw new NotFoundException('Cotización no encontrada.');
    const { number, issuedAt } = quote;
    if (number === null || issuedAt === null) {
      throw new ConflictException(
        'Emite la cotización antes de descargar el PDF.',
      );
    }
    const items = await this.prisma.orm.dentistry.QuotationItem.where({
      organizationId,
      quotationId: id,
    })
      .orderBy((line) => line.position.asc())
      .select('serviceName', 'quantity', 'unitPriceMinor')
      .all();
    return { ...quote, number, issuedAt, items };
  }

  async save(
    actor: DentistryPrincipal,
    dto: DraftDto,
    edit?: { id: string; rowVersion: number },
  ) {
    const { organizationId, membershipId, permissions } = actor;
    if (!permissions.includes('dentistry:services:read'))
      throw new ForbiddenException('Necesitas acceso al catálogo.');
    if (dto.patientId) {
      const plan = await this.plans.read(organizationId);
      if (
        !plan ||
        !isModuleEnabled(plan, 'patients') ||
        !permissions.includes('dentistry:patients:read')
      )
        throw new ForbiddenException('Necesitas acceso a pacientes.');
    }
    const validUntilDate =
      parseCivilDate(dto.validUntilDate, 'validUntilDate') ?? null;
    return this.prisma.transaction(async (tx) => {
      if (edit) await lockQuotation(tx, edit.id);
      const { Patient, DentalService, Quotation, QuotationItem } =
        tx.orm.dentistry;
      let patientName: string | null = null;
      if (dto.patientId) {
        const patient = await Patient.first({
          id: dto.patientId,
          organizationId,
          deletedAt: null,
        });
        if (!patient) throw new NotFoundException('Paciente no encontrado.');
        patientName = (patient.firstName + ' ' + patient.lastName).trim();
      }
      const services = await DentalService.where({
        organizationId,
        isActive: true,
      })
        .where((row) => row.id.in(dto.items.map((item) => item.serviceId)))
        .all();
      const { items, totalMinor } = priceDraft(
        dto,
        services,
        permissions.includes('dentistry:quotations:override-price'),
      );
      const data = {
        title: dto.title.trim(),
        currency: dto.currency,
        patientId: dto.patientId ?? null,
        patientName,
        validUntilDate,
        notes: dto.notes?.trim() || null,
        totalMinor,
      };
      const quote = edit
        ? await Quotation.where({
            organizationId,
            ...edit,
            status: 'DRAFT',
          }).update({
            ...data,
            updatedByMembershipId: membershipId,
            rowVersion: edit.rowVersion + 1,
          })
        : await Quotation.create({
            ...data,
            organizationId,
            createdByMembershipId: membershipId,
          });
      if (!quote) throw stale();
      const scope = { organizationId, quotationId: quote.id };
      if (edit) await QuotationItem.where(scope).deleteAll();
      await QuotationItem.createAll(
        items.map((item) => ({ ...item, ...scope })),
      );
      return quote;
    });
  }

  async convert(
    actor: DentistryPrincipal,
    id: string,
    dto: ConvertQuotationDto,
  ) {
    const { organizationId, membershipId, permissions } = actor;
    const plan = await this.plans.read(organizationId);
    if (
      !permissions.includes('dentistry:treatments:create') ||
      !permissions.includes('dentistry:patients:read') ||
      !permissions.includes('dentistry:quotations:read') ||
      !plan ||
      !isModuleEnabled(plan, 'patients')
    ) {
      throw new ForbiddenException(
        'Necesitas acceso al paciente, la cotización y el alta de tratamientos.',
      );
    }
    const title = normalizeTitle(dto.title);
    return this.prisma.transaction(async (tx) => {
      await lockQuotation(tx, id);
      const { Quotation, Treatment, Patient } = tx.orm.dentistry;
      const quote = await Quotation.first({ organizationId, id });
      if (!quote) throw new NotFoundException('Cotización no encontrada.');
      if (quote.patientId && quote.patientId !== dto.patientId)
        throw new ConflictException(
          'La cotización corresponde a otro paciente.',
        );
      const patient = await Patient.first({
        id: dto.patientId,
        organizationId,
        deletedAt: null,
      });
      if (!patient) throw new NotFoundException('Paciente no encontrado.');
      const patientId = patient.id;
      // Un reintento de la misma asignación devuelve el tratamiento original.
      if (quote.convertedAt) {
        const existing = await Treatment.where({
          organizationId,
          patientId,
          quotationId: id,
        })
          .select('id', 'patientId')
          .first();
        if (existing) return existing;
        throw stale();
      }
      if (quote.status !== 'ISSUED' || quote.rowVersion !== dto.rowVersion)
        throw stale();
      const converted = await Quotation.where({
        organizationId,
        id,
        rowVersion: dto.rowVersion,
        status: 'ISSUED',
        convertedAt: null,
      }).update({
        patientId,
        convertedAt: new Date(),
        updatedByMembershipId: membershipId,
        rowVersion: dto.rowVersion + 1,
      });
      if (!converted) throw stale();
      const budget = {
        agreedPriceMinor: converted.totalMinor,
        currency: converted.currency,
      };
      assertValidBudget(budget);
      const treatment = await Treatment.create({
        organizationId,
        patientId,
        quotationId: id,
        title,
        status: 'ACCEPTED',
        ...budget,
        practitionerMembershipId: membershipId,
        createdByMembershipId: membershipId,
        estimatedSessions: dto.estimatedSessions ?? null,
      });
      return { id: treatment.id, patientId };
    });
  }

  async transition(
    actor: DentistryPrincipal,
    id: string,
    rowVersion: number,
    status: Destination,
  ) {
    const { organizationId, membershipId } = actor;
    return this.prisma.transaction(async (tx) => {
      await lockQuotation(tx, id);
      const where = { organizationId, id, rowVersion };
      const current = await tx.orm.dentistry.Quotation.first(where);
      if (!current || current.convertedAt) throw stale();
      assertTransition(current.status, status);
      const issue =
        status === 'ISSUED'
          ? {
              ...(await issuerDetails(tx, organizationId)),
              number: await nextNumber(tx, organizationId),
              issuedAt: new Date(),
            }
          : {};
      const result = await tx.orm.dentistry.Quotation.where(where).update({
        ...issue,
        status,
        rowVersion: rowVersion + 1,
        updatedByMembershipId: membershipId,
      });
      if (!result) throw stale();
      return result;
    });
  }
}

function presentQuotation<
  T extends { convertedAt: Date | null; status: string },
>(row: T) {
  return row.convertedAt ? { ...row, status: 'CONVERTED' } : row;
}

async function issuerDetails(tx: TransactionContext, organizationId: string) {
  const organization = await tx.orm.core.Organization.where({
    id: organizationId,
  })
    .select('name', 'phone', 'email', 'timezone')
    .first();
  if (!organization) throw new NotFoundException('Clínica no encontrada.');
  return {
    issuerName: organization.name,
    issuerContact:
      [organization.phone, organization.email].filter(Boolean).join(' · ') ||
      null,
    issuerTimeZone: organization.timezone,
  };
}

// El editor, la emisión y la conversión deben leer la versión después de tomar el mismo bloqueo.
function lockQuotation(tx: TransactionContext, id: string) {
  return lockKey(tx, 'dentistry:quotation:' + id.toLowerCase());
}

async function lockKey(tx: TransactionContext, key: string) {
  await tx.execute(
    db.raw
      .sql`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))::text AS locked`
      .returnsRow({ locked: 'pg/text@1' })
      .build(),
  );
}

// Numeración por clínica, incluyendo cotizaciones anuladas después de emitirse.
async function nextNumber(tx: TransactionContext, organizationId: string) {
  await lockKey(tx, 'dentistry:quotation-number:' + organizationId);
  const { last } = await tx.orm.dentistry.Quotation.where({
    organizationId,
  }).aggregate((agg) => ({ last: agg.max('number') }));
  return (last ?? 0) + 1;
}
