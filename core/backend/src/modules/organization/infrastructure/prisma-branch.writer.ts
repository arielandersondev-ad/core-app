import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../common/infrastructure/prisma.service.js';
import type { TransactionContext } from '../../../common/infrastructure/prisma-tx.js';
import { writeAuditLog } from '../../../common/infrastructure/prisma-audit.writer.js';
import { isPostgresUniqueViolation } from '../../../common/infrastructure/postgres-error.js';
import type { Branch, CreateBranch } from '../domain/entities/branch.entity.js';
import type { BranchCreationActor } from '../domain/repositories/branch.repository.js';
import { toBranchEntity } from './branch.mapper.js';
import { assertOrganizationQuota } from '../../plan/infrastructure/organization-plan-quota.js';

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
