import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../common/infrastructure/prisma.service.js';
import { writeAuditLog } from '../../../common/infrastructure/prisma-audit.writer.js';
import {
  CreateUserWithAccess,
  FailedLoginPolicy,
  MembershipSummary,
  User,
  UserAuthRecord,
  UserWithMembership,
} from '../domain/entities/user.entity.js';
import { UserRepository } from '../domain/repositories/user.repository.js';
import type {
  OrganizationUserListScope,
  UserListItem,
} from '../domain/entities/user-list-item.js';
import { PasswordHasher } from '../domain/services/password-hasher.js';
import { isPostgresUniqueViolation } from '../../../common/infrastructure/postgres-error.js';
import { MembershipAlreadyExistsError } from '../domain/errors/membership-already-exists.error.js';
import { assertOrganizationQuota } from '../../plan/infrastructure/organization-plan-quota.js';
import { or } from '@prisma/orm-postgres/orm-client';
import {
  createPaginatedResult,
  DEFAULT_PAGE,
  DEFAULT_PAGE_SIZE,
  type PaginatedResult,
} from '../../../common/pagination/pagination.js';
import type { ListUsersQueryDto } from '../presentation/dto/list-users.query.dto.js';

const MEMBERSHIP_ACTIVE_USER_ORG_UNIQUE_INDEX =
  'membership_org_user_uidx_97d1e537';

type UserRow = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  status: string;
  emailVerifiedAt: Date | null;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

function toUserEntity(row: UserRow): User {
  return {
    id: row.id,
    email: row.email,
    firstName: row.firstName,
    lastName: row.lastName,
    phone: row.phone,
    status: row.status,
    emailVerifiedAt: row.emailVerifiedAt,
    deleted: row.deletedAt !== null,
    deletedAt: row.deletedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

@Injectable()
export class PrismaUserRepository extends UserRepository {
  constructor(
    private prisma: PrismaService,
    private passwordHasher: PasswordHasher,
  ) {
    super();
  }

  async listUsers(query?: ListUsersQueryDto): Promise<PaginatedResult<UserListItem>> {
    let userQuery = this.prisma.orm.core.User.where({
      deletedAt: null,
    });

    if (query?.status && query.status !== "all") {
      userQuery = userQuery.where({ status: query.status.toUpperCase() });
    }

    const search = query?.search?.trim();
    if (search) {
      const pattern = '%' + search.replace(/[\\%_]/g, (m) => '\\' + m) + '%';
      userQuery = userQuery.where((u) =>
        or(
          u.firstName.ilike(pattern),
          u.lastName.ilike(pattern),
          u.email.ilike(pattern),
          u.phone.ilike(pattern),
        ),
      );
    }

    const limit = Math.max(1, query?.limit ?? query?.pageSize ?? DEFAULT_PAGE_SIZE);
    let page = Math.max(1, query?.page ?? DEFAULT_PAGE);
    let skip: number;

    if (query?.offset !== undefined && query.offset >= 0) {
      skip = query.offset;
      page = Math.floor(skip / limit) + 1;
    } else {
      skip = (page - 1) * limit;
    }

    const { totalItems } = await userQuery.aggregate((aggregate) => ({
      totalItems: aggregate.count(),
    }));

    const paginatedUsers = await userQuery
      .orderBy([
        (u) => u.lastName.asc(),
        (u) => u.firstName.asc(),
        (u) => u.id.asc(),
      ])
      .skip(skip)
      .take(limit)
      .all();

    const [memberships, organizations, branches, membershipBranches, roles, membershipRoles] = await Promise.all([
      this.prisma.orm.core.OrganizationMembership.all(),
      this.prisma.orm.core.Organization.all(),
      this.prisma.orm.core.Branch.all(),
      this.prisma.orm.core.OrganizationMembershipBranch.all(),
      this.prisma.orm.core.Role.all(),
      this.prisma.orm.core.OrganizationMembershipRole.all(),
    ]);
    const organizationsById = new Map(organizations.filter((item) => !item.deletedAt).map((item) => [String(item.id), item]));
    const branchesById = new Map(branches.filter((item) => !item.deletedAt).map((item) => [String(item.id), item]));
    const rolesById = new Map(roles.filter((item) => !item.deletedAt).map((item) => [String(item.id), item]));

    const items: UserListItem[] = paginatedUsers.map((user) => ({
      id: String(user.id),
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      status: user.status,
      createdAt: user.createdAt,
      memberships: memberships
        .filter((membership) => !membership.deletedAt && String(membership.userId) === String(user.id))
        .map((membership) => ({
          membershipId: String(membership.id),
          organizationId: String(membership.organizationId),
          status: membership.status,
          organizationName: organizationsById.get(String(membership.organizationId))?.name ?? "Organización no disponible",
          branchNames: membershipBranches
            .filter((link) => !link.deletedAt && String(link.membershipId) === String(membership.id))
            .map((link) => branchesById.get(String(link.branchId))?.name)
            .filter((name): name is string => Boolean(name)),
          roleNames: membershipRoles
            .filter((link) => !link.deletedAt && String(link.membershipId) === String(membership.id))
            .map((link) => rolesById.get(String(link.roleId))?.name)
            .filter((name): name is string => Boolean(name)),
        })),
    }));

    return createPaginatedResult(
      items,
      { page, limit, pageSize: limit, offset: skip },
      totalItems,
    );
  }

  async listUsersByOrganizationScope(
    scope: OrganizationUserListScope,
  ): Promise<UserListItem[]> {
    const organization = await this.prisma.orm.core.Organization.first({
      id: scope.organizationId,
    });
    if (!organization || organization.deletedAt || organization.status !== 'ACTIVE') {
      return [];
    }

    const memberships = await this.prisma.orm.core.OrganizationMembership.where({
      organizationId: scope.organizationId,
      deletedAt: null,
      status: 'ACTIVE',
    }).all();
    const allowedBranchIds = scope.branchIds === null
      ? null
      : new Set(scope.branchIds);

    const items = await Promise.all(memberships.map(async (membership) => {
      const membershipBranches = await this.prisma.orm.core.OrganizationMembershipBranch.where({
        membershipId: membership.id,
        deletedAt: null,
      }).all();
      const branches = (await Promise.all(membershipBranches.map(async (link) => {
        const branch = await this.prisma.orm.core.Branch.first({ id: link.branchId });
        if (
          !branch ||
          branch.deletedAt ||
          branch.status !== 'ACTIVE' ||
          String(branch.organizationId) !== scope.organizationId
        ) {
          return null;
        }
        return branch;
      }))).filter((branch): branch is NonNullable<typeof branch> => Boolean(branch));

      const visibleBranches = allowedBranchIds === null
        ? branches
        : branches.filter((branch) => allowedBranchIds.has(String(branch.id)));
      if (allowedBranchIds !== null && visibleBranches.length === 0) return null;

      const user = await this.prisma.orm.core.User.first({ id: membership.userId });
      if (!user || user.deletedAt) return null;

      const membershipRoles = await this.prisma.orm.core.OrganizationMembershipRole.where({
        membershipId: membership.id,
        deletedAt: null,
      }).all();
      const roleNames = (await Promise.all(membershipRoles.map(async (link) => {
        const role = await this.prisma.orm.core.Role.first({ id: link.roleId });
        if (
          !role ||
          role.deletedAt ||
          (role.organizationId !== null &&
            String(role.organizationId) !== scope.organizationId)
        ) {
          return null;
        }
        return role.name;
      }))).filter((name): name is string => Boolean(name));

      return {
        id: String(user.id),
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        status: user.status,
        createdAt: user.createdAt,
        memberships: [{
          membershipId: String(membership.id),
          organizationId: scope.organizationId,
          status: membership.status,
          organizationName: organization.name,
          branchNames: visibleBranches.map((branch) => branch.name),
          roleNames,
        }],
      } satisfies UserListItem;
    }));

    return items.filter((item): item is UserListItem => item !== null);
  }

  async emailExists(email: string): Promise<boolean> {
    const row = await this.prisma.orm.core.User.where({ email }).first();

    return !!row && !row.deletedAt;
  }

  async findAuthRecord(email: string): Promise<UserAuthRecord | null> {
    return this.loadAuthRecord(email, true);
  }

  // enforceLock=false se usa al renovar sesiones: el bloqueo por intentos fallidos frena el
  // login por contraseña, pero no debe permitir que un atacante cierre sesiones ajenas.
  private async loadAuthRecord(email: string, enforceLock: boolean): Promise<UserAuthRecord | null> {
    const userRow = await this.prisma.orm.core.User.where({ email }).first();

    if (!userRow || userRow.deletedAt || userRow.status !== 'ACTIVE') {
      return null;
    }

    const auth = await this.prisma.orm.core.UserCredential.where({
      userId: userRow.id,
    }).first();

    if (
      !auth ||
      auth.deletedAt ||
      auth.passwordHash.trim().length === 0 ||
      (enforceLock && auth.lockedUntil !== null && auth.lockedUntil > new Date())
    ) {
      return null;
    }

    const memberships = await this.prisma.orm.core.OrganizationMembership.where({
      userId: userRow.id,
      deletedAt: null,
    }).all();

    const activeMemberships = memberships.filter(
      (membership) => membership.status === 'ACTIVE',
    );

    if (activeMemberships.length !== 1) {
      return null;
    }

    const membership = activeMemberships[0];
    const organization = await this.prisma.orm.core.Organization.first({
      id: membership.organizationId,
    });

    if (
      !organization ||
      organization.deletedAt ||
      organization.status !== 'ACTIVE'
    ) {
      return null;
    }

    const branchIds = new Set<string>();
    const membershipBranches =
      await this.prisma.orm.core.OrganizationMembershipBranch.where({
        membershipId: membership.id,
        deletedAt: null,
      }).all();

    // Orden determinista: la primera es la asignación vigente más antigua (createdAt y luego id).
    // El token de Dentistry usa esa primera sucursal cuando no hay otra elegida (HAG-103).
    membershipBranches.sort(
      (a, b) =>
        a.createdAt.getTime() - b.createdAt.getTime() ||
        String(a.id).localeCompare(String(b.id)),
    );

    for (const membershipBranch of membershipBranches) {
      const branch = await this.prisma.orm.core.Branch.first({
        id: membershipBranch.branchId,
      });
      if (
        branch &&
        !branch.deletedAt &&
        branch.status === 'ACTIVE' &&
        branch.organizationId === membership.organizationId
      ) {
        branchIds.add(String(branch.id));
      }
    }

    const permissions = new Set<string>();
    const membershipRoles = await this.prisma.orm.core.OrganizationMembershipRole.where({
      membershipId: membership.id,
      deletedAt: null,
    }).all();

    for (const membershipRole of membershipRoles) {
      const role = await this.prisma.orm.core.Role.first({
        id: membershipRole.roleId,
      });
      if (
        role &&
        !role.deletedAt &&
        (role.organizationId === null ||
          role.organizationId === membership.organizationId)
      ) {
        const assignments = await this.prisma.orm.core.RolePermission.where({
          roleId: role.id,
        }).all();
        for (const assignment of assignments) {
          const permission = await this.prisma.orm.core.Permission.first({
            id: assignment.permissionId,
          });
          if (permission) permissions.add(permission.code);
        }
      }
    }

    return {
      user: toUserEntity(userRow),
      membershipId: String(membership.id),
      organizationId: String(membership.organizationId),
      branchIds: [...branchIds],
      permissions: [...permissions].sort(),
      passwordHash: auth.passwordHash,
      passwordChangedAt: auth.passwordChangedAt,
      lockedUntil: auth.lockedUntil,
    };
  }

  async findAuthRecordByUserId(userId: string): Promise<UserAuthRecord | null> {
    const user = await this.prisma.orm.core.User.first({ id: userId });
    if (!user) return null;
    const record = await this.loadAuthRecord(user.email, false);
    return record && record.user.id === userId ? record : null;
  }

  async registerFailedLogin(userId: string, policy: FailedLoginPolicy): Promise<boolean> {
    const credential = await this.prisma.orm.core.UserCredential.where({ userId }).first();
    if (!credential || credential.deletedAt) return false;

    const attempts = credential.failedAttempts + 1;
    if (attempts >= policy.maxAttempts) {
      await this.prisma.orm.core.UserCredential.where({ id: credential.id }).update({
        failedAttempts: 0,
        lockedUntil: new Date(policy.now.getTime() + policy.lockDurationMs),
      });
      return true;
    }

    await this.prisma.orm.core.UserCredential.where({ id: credential.id }).update({
      failedAttempts: attempts,
    });
    return false;
  }

  async clearFailedLogins(userId: string): Promise<void> {
    const credential = await this.prisma.orm.core.UserCredential.where({ userId }).first();
    if (!credential || (credential.failedAttempts === 0 && credential.lockedUntil === null)) return;

    await this.prisma.orm.core.UserCredential.where({ id: credential.id }).update({
      failedAttempts: 0,
      lockedUntil: null,
    });
  }

  async findCurrentSession(
    userId: string,
    membershipId: string,
    organizationId: string,
  ): Promise<UserAuthRecord | null> {
    const user = await this.prisma.orm.core.User.first({ id: userId });
    if (!user) return null;
    const record = await this.findAuthRecord(user.email);
    if (!record || record.user.id !== userId ||
      record.membershipId !== membershipId || record.organizationId !== organizationId) {
      return null;
    }
    return record;
  }

  async findUserWithOrganizations(
    userId: string,
  ): Promise<{ user: User; organizationIds: string[] } | null> {
    const row = await this.prisma.orm.core.User.first({ id: userId });
    if (!row || row.deletedAt) return null;
    const memberships = await this.prisma.orm.core.OrganizationMembership.where({
      userId: row.id,
      deletedAt: null,
    }).all();
    return {
      user: toUserEntity(row),
      organizationIds: [...new Set(memberships.map((membership) => String(membership.organizationId)))],
    };
  }

  async createUserWithMembership(
    input: CreateUserWithAccess,
  ): Promise<UserWithMembership> {
    // El hash se calcula ANTES de abrir la transacción para no sostener
    // una conexión de base de datos durante el hashing (lento por diseño).
    const passwordHash = await this.passwordHasher.hash(input.password);

    try {
      return await this.prisma.transaction(async (tx) => {
        const organization = await tx.orm.core.Organization.first({
          id: input.organizationId,
        });
        if (
          !organization ||
          organization.deletedAt ||
          organization.status !== 'ACTIVE'
        ) {
          throw new BadRequestException(
            `La organización ${input.organizationId} no existe`,
          );
        }

        await assertOrganizationQuota(tx, input.organizationId, 'members', async () => {
          const { totalItems } = await tx.orm.core.OrganizationMembership.where({
            organizationId: input.organizationId,
            deletedAt: null,
          }).aggregate((aggregate) => ({ totalItems: aggregate.count() }));
          return totalItems;
        });

        for (const branchId of input.branchIds) {
          const branch = await tx.orm.core.Branch.first({
            id: branchId,
          });
          if (
            !branch ||
            branch.deletedAt ||
            branch.status !== 'ACTIVE' ||
            branch.organizationId !== input.organizationId
          ) {
            throw new BadRequestException(
              `La sucursal ${branchId} no pertenece a la organización indicada`,
            );
          }
        }

        for (const roleId of input.roleIds) {
          const role = await tx.orm.core.Role.first({ id: roleId });
          if (
            !role ||
            role.deletedAt ||
            (role.organizationId !== null &&
              role.organizationId !== input.organizationId)
          ) {
            throw new BadRequestException(
              `El rol ${roleId} no es válido para la organización indicada`,
            );
          }
        }

        const userRow = await tx.orm.core.User.create({
          email: input.email,
          firstName: input.firstName,
          lastName: input.lastName,
          phone: input.phone,
        });

        await tx.orm.core.UserCredential.create({
          userId: userRow.id,
          passwordHash,
        });

        const existingMembership = await tx.orm.core.OrganizationMembership.where({
          userId: userRow.id,
          organizationId: input.organizationId,
          deletedAt: null,
        }).first();
        if (existingMembership) {
          throw new MembershipAlreadyExistsError();
        }

        const membershipRow = await tx.orm.core.OrganizationMembership.create({
          userId: userRow.id,
          organizationId: input.organizationId,
          status: 'ACTIVE',
          joinedAt: new Date(),
        });

        const membershipBranchRows: { id: string; branchId: string }[] = [];
        for (const branchId of input.branchIds) {
          membershipBranchRows.push(
            await tx.orm.core.OrganizationMembershipBranch.create({
              membershipId: membershipRow.id,
              branchId: branchId,
            }),
          );
        }

        const membershipRoleRows: { id: string; roleId: string }[] = [];
        for (const roleId of input.roleIds) {
          membershipRoleRows.push(
            await tx.orm.core.OrganizationMembershipRole.create({
              membershipId: membershipRow.id,
              roleId: roleId,
            }),
          );
        }

        await writeAuditLog(tx, {
          organizationId: input.organizationId,
          userId: userRow.id,
          action: 'USER_CREATED',
          resource: 'User',
          resourceId: userRow.id,
          metadata: { email: input.email },
        });

        await writeAuditLog(tx, {
          organizationId: input.organizationId,
          userId: userRow.id,
          action: 'MEMBERSHIP_CREATED',
          resource: 'OrganizationMembership',
          resourceId: membershipRow.id,
          metadata: {
            branchesLinked: membershipBranchRows.length,
            rolesLinked: membershipRoleRows.map((row) => row.roleId),
          },
        });

        const membership: MembershipSummary = {
          id: membershipRow.id,
          userId: membershipRow.userId,
          organizationId: membershipRow.organizationId,
          status: membershipRow.status,
          joinedAt: membershipRow.joinedAt,
          branchIds: input.branchIds,
          roleIds: input.roleIds,
        };

        return {
          user: toUserEntity(userRow),
          membership,
        };
      });
    } catch (error) {
      if (
        error instanceof MembershipAlreadyExistsError ||
        isPostgresUniqueViolation(error, [
          MEMBERSHIP_ACTIVE_USER_ORG_UNIQUE_INDEX,
        ])
      ) {
        throw new MembershipAlreadyExistsError();
      }
      throw error;
    }
  }
}
