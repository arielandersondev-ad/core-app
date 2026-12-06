import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../common/infrastructure/prisma.service.js';
import type { TransactionContext } from '../../../common/infrastructure/prisma-tx.js';
import { writeAuditLog } from '../../../common/infrastructure/prisma-audit.writer.js';
import { isPostgresUniqueViolation } from '../../../common/infrastructure/postgres-error.js';
import type { Branch, CreateBranch } from '../domain/entities/branch.entity.js';
import type { BranchCreationActor } from '../domain/repositories/branch.repository.js';
import { toBranchEntity } from './branch.mapper.js';
import {
  assertOrganizationQuota,
  findOrganizationLimit,
  lockOrganizationQuota,
} from '../../plan/infrastructure/organization-plan-quota.js';
import { PlanLimitReachedException } from '../../plan/domain/plan-limit-reached.exception.js';
import {
  BRANCH_AUDIT_ACTIONS,
  BRANCH_STATUSES,
  type ChangeBranchStatusInput,
  type ChangeBranchStatusResult,
} from '../domain/entities/branch-status.js';

/** Versión del payload `metadata` de BRANCH_DEACTIVATED/REACTIVATED. */
const BRANCH_STATUS_AUDIT_SCHEMA_VERSION = 1;

function branchNotFound(): NotFoundException {
  return new NotFoundException({
    statusCode: 404,
    code: 'BRANCH_NOT_FOUND',
    message: 'La sucursal no existe.',
  });
}

/** Índice único parcial `(organizationId, code)` de sucursales no eliminadas. */
const BRANCH_CODE_UNIQUE_INDEX = 'branch_org_code_uidx_86acfd58';

function branchCodeTaken(code: string | null | undefined): ConflictException {
  return new ConflictException({
    statusCode: 409,
    code: 'BRANCH_CODE_ALREADY_EXISTS',
    branchCode: code ?? null,
    message: 'Ya existe una sucursal con ese código en la organización.',
  });
}

@Injectable()
export class PrismaBranchWriter {
  constructor(private readonly prisma: PrismaService) {}

  async createInOrganization(
    data: CreateBranch & { organizationId: string },
    actor: BranchCreationActor,
  ): Promise<Branch> {
    const { organizationId } = data;
    try {
      return await this.prisma.transaction(async (tx) => {
        const organization = await tx.orm.core.Organization.first({ id: organizationId });
        if (!organization || organization.deletedAt || organization.status !== 'ACTIVE') {
          throw new NotFoundException({
            statusCode: 404,
            code: 'ORGANIZATION_NOT_FOUND',
            message: 'La organización no existe o no está activa.',
          });
        }

        // Toma el bloqueo de cupo de la organización antes de contar (HAG-128).
        await assertOrganizationQuota(tx, organizationId, 'branches', async () => {
          const { totalItems } = await tx.orm.core.Branch.where({
            organizationId,
            deletedAt: null,
          }).aggregate((aggregate) => ({ totalItems: aggregate.count() }));
          return totalItems;
        });

        if (data.code) {
          const existing = await tx.orm.core.Branch.where({
            organizationId,
            code: data.code,
            deletedAt: null,
          }).first();
          if (existing) throw branchCodeTaken(data.code);
        }

        const branch = await this.createInTransaction(tx, data);
        await writeAuditLog(tx, {
          organizationId,
          branchId: branch.id,
          userId: actor.userId,
          actorMembershipId: actor.membershipId,
          action: 'BRANCH_CREATED',
          resource: 'Branch',
          resourceId: branch.id,
          metadata: { schemaVersion: 1, name: branch.name, code: branch.code },
        });
        return branch;
      });
    } catch (error) {
      // Carrera con otra alta del mismo código: la base de datos es la que decide.
      if (isPostgresUniqueViolation(error, [BRANCH_CODE_UNIQUE_INDEX])) {
        throw branchCodeTaken(data.code);
      }
      throw error;
    }
  }

  /**
   * Desactivar o reactivar una sucursal (HAG-142). Toma el mismo bloqueo que el alta de
   * sucursales de la organización, así que el conteo de activas y el del cupo no compiten
   * con otra alta, desactivación o reactivación simultánea.
   */
  async changeStatus(input: ChangeBranchStatusInput): Promise<ChangeBranchStatusResult> {
    const { action, branchId, actor } = input;
    return this.prisma.transaction(async (tx) => {
      const found = await tx.orm.core.Branch.first({ id: branchId });
      if (!found || found.deletedAt) throw branchNotFound();
      const organizationId = String(found.organizationId);
      const organization = await tx.orm.core.Organization.first({ id: organizationId });
      if (!organization || organization.deletedAt) throw branchNotFound();

      await lockOrganizationQuota(tx, organizationId, 'branches');
      // Releída con el bloqueo tomado: otra petición pudo cambiarla mientras esperábamos.
      const branch = await tx.orm.core.Branch.first({ id: branchId });
      if (!branch || branch.deletedAt) throw branchNotFound();

      const previousStatus = branch.status;
      const target = action === 'deactivate' ? BRANCH_STATUSES.inactive : BRANCH_STATUSES.active;
      if (previousStatus === target) {
        return { branchId, organizationId, status: previousStatus, changed: false };
      }
      const expected = action === 'deactivate' ? BRANCH_STATUSES.active : BRANCH_STATUSES.inactive;
      if (previousStatus !== expected) {
        throw new ConflictException({
          statusCode: 409,
          code: 'BRANCH_STATUS_CONFLICT',
          status: previousStatus,
          message: 'La sucursal no está en un estado que permita este cambio.',
        });
      }

      const activeBranches = await tx.orm.core.Branch.where({
        organizationId,
        status: BRANCH_STATUSES.active,
        deletedAt: null,
      }).all();
      const otherActive = activeBranches.filter((row) => String(row.id) !== branchId).length;

      if (action === 'deactivate' && otherActive === 0) {
        throw new ConflictException({
          statusCode: 409,
          code: 'LAST_ACTIVE_BRANCH',
          message: 'La organización debe conservar al menos una sucursal activa.',
        });
      }
      if (action === 'reactivate') {
        // El plan limita cuántas sucursales están habilitadas: la reactivada vuelve a contar.
        const limit = await findOrganizationLimit(tx, organizationId, 'branches');
        if (limit !== null && otherActive >= limit) {
          throw new PlanLimitReachedException('branches', limit);
        }
      }

      await tx.orm.core.Branch.where({ id: branch.id }).update({ status: target });
      await writeAuditLog(tx, {
        organizationId,
        branchId,
        userId: actor.userId,
        actorMembershipId: actor.membershipId,
        action: BRANCH_AUDIT_ACTIONS[action],
        resource: 'Branch',
        resourceId: branchId,
        ipAddress: input.client.ipAddress ?? undefined,
        userAgent: input.client.userAgent ?? undefined,
        metadata: {
          schemaVersion: BRANCH_STATUS_AUDIT_SCHEMA_VERSION,
          previousStatus,
          status: target,
          reason: input.reason,
        },
      });

      return { branchId, organizationId, status: target, changed: true };
    });
  }

  async createInTransaction(
    tx: TransactionContext,
    data: CreateBranch,
  ): Promise<Branch> {
    const row = await tx.orm.core.Branch.create({
      ...data,
      organizationId: data.organizationId,
    });
    return toBranchEntity(row);
  }
}
