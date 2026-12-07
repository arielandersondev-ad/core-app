import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../common/infrastructure/prisma.service.js';
import { pickTimeZone } from '../../../common/time/zoned-time.js';
import type { AssignedBranch } from '../domain/branch.js';
import { BranchDirectory } from '../domain/repositories/branch.directory.js';

const time = (value: Date | null | undefined) => value?.getTime() ?? 0;

/** Tres consultas en lote (membresía, asignaciones y sucursales), sin N+1. */
@Injectable()
export class PrismaBranchDirectory extends BranchDirectory {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async assignedTo(organizationId: string, membershipId: string): Promise<AssignedBranch[]> {
    const core = this.prisma.orm.core;
    const [membership, organization] = await Promise.all([
      // La membresía debe ser de la organización del token: nunca se listan sucursales ajenas.
      core.OrganizationMembership.first({ id: membershipId, organizationId, deletedAt: null }),
      core.Organization.first({ id: organizationId }),
    ]);
    if (!membership) return [];

    const assignments = (
      await core.OrganizationMembershipBranch.where({ membershipId, deletedAt: null }).all()
    ).sort(
      (a, b) =>
        time(a.createdAt) - time(b.createdAt) || String(a.id).localeCompare(String(b.id)),
    );
    const ids = [...new Set(assignments.map((row) => String(row.branchId)))];
    if (ids.length === 0) return [];

    const branches = await core.Branch.where({ organizationId, status: 'ACTIVE', deletedAt: null })
      .where((branch) => branch.id.in(ids))
      .all();
    const byId = new Map(branches.map((branch) => [String(branch.id), branch]));
    const fallbackZone = pickTimeZone(organization?.timezone);

    return ids.flatMap((id) => {
      const branch = byId.get(id);
      return branch
        ? [{ id, name: branch.name, timeZone: pickTimeZone(branch.timezone, fallbackZone) }]
        : [];
    });
  }
}
