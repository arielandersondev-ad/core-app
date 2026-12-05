import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../common/infrastructure/prisma.service.js';
import { memberDisplayName } from '../domain/member.js';
import { MemberDirectory } from '../domain/repositories/member.directory.js';

/** Dos consultas en lote (membresías y usuarios), sin N+1. */
@Injectable()
export class PrismaMemberDirectory extends MemberDirectory {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async displayNames(
    organizationId: string,
    membershipIds: readonly string[],
  ): Promise<Map<string, string>> {
    const names = new Map<string, string>();
    const ids = [...new Set(membershipIds)];
    if (ids.length === 0) return names;

    const core = this.prisma.orm.core;
    // Solo la organización del token: un id de otro tenant no revela su nombre.
    const memberships = await core.OrganizationMembership.where({ organizationId })
      .where((membership) => membership.id.in(ids))
      .all();
    if (memberships.length === 0) return names;

    const users = await core.User.where((user) =>
      user.id.in([...new Set(memberships.map((membership) => String(membership.userId)))]),
    ).all();
    const userById = new Map(users.map((user) => [String(user.id), user]));

    for (const membership of memberships) {
      const user = userById.get(String(membership.userId));
      if (user) names.set(String(membership.id), memberDisplayName(user));
    }
    return names;
  }
}
