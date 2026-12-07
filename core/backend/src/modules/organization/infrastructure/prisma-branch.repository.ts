import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../common/infrastructure/prisma.service.js';
import type { Branch, CreateBranch } from '../domain/entities/branch.entity.js';
import type { ChangeBranchStatusInput, ChangeBranchStatusResult } from '../domain/entities/branch-status.js';
import {
  BranchRepository,
  type BranchCreationActor,
  type BranchSummary,
} from '../domain/repositories/branch.repository.js';
import { toBranchEntity } from './branch.mapper.js';
import { PrismaBranchWriter } from './prisma-branch.writer.js';

@Injectable()
export class PrismaBranchRepository extends BranchRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly writer: PrismaBranchWriter,
  ) {
    super();
  }

  async listByOrganization(organizationId: string): Promise<Branch[]> {
    const rows = await this.prisma.orm.core.Branch.where({
      organizationId: organizationId,
    }).all();

    return rows.filter((row) => !row.deletedAt).map(toBranchEntity);
  }

  async summarize(): Promise<BranchSummary> {
    const organizations = await this.prisma.orm.core.Organization.where({ deletedAt: null }).all();
    const organizationIds = organizations.map((organization) => String(organization.id));
    if (organizationIds.length === 0) return { total: 0, active: 0 };

    const branches = this.prisma.orm.core.Branch.where({ deletedAt: null })
      .where((branch) => branch.organizationId.in(organizationIds));
    const [{ total }, { active }] = await Promise.all([
      branches.aggregate((aggregate) => ({ total: aggregate.count() })),
      branches.where({ status: 'ACTIVE' }).aggregate((aggregate) => ({ active: aggregate.count() })),
    ]);
    return { total, active };
  }

  async createInOrganization(
    branch: CreateBranch & { organizationId: string },
    actor: BranchCreationActor,
  ): Promise<Branch> {
    return this.writer.createInOrganization(branch, actor);
  }

  async changeStatus(input: ChangeBranchStatusInput): Promise<ChangeBranchStatusResult> {
    return this.writer.changeStatus(input);
  }
}
