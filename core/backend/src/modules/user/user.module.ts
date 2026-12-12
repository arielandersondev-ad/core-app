import { ClinicTeamTokenVerifier } from '../auth/infrastructure/security/jwt/jose-access-token-verifier.js';
import { ClinicTeamReader } from './infrastructure/clinic-team.js';
import { ClinicTeamController } from './presentation/http/clinic-team.controller.js';
import { ClinicTeamGuard } from './presentation/http/guards/clinic-team.guard.js';
import { Module } from "@nestjs/common";
import { PrismaUserRepository } from "./infrastructure/prisma-user.repository.js";
import { BcryptPasswordHasher } from "./infrastructure/bcrypt-password-hasher.js";
import { UserController } from "./presentation/http/user.controller.js";
import { CreateUserUseCase } from "./application/use-case/create-user.use-case.js";
import { UserRepository } from "./domain/repositories/user.repository.js";
import { PasswordHasher } from "./domain/services/password-hasher.js";
import { AuthSecurityModule } from '../auth/auth-security.module.js';
import { ListUsersUseCase } from './application/use-case/list-users.use-case.js';
import { GetUserUseCase } from './application/use-case/get-user.use-case.js';
import { ReplaceMembershipBranchesUseCase } from './application/use-case/replace-membership-branches.use-case.js';
import { MembershipBranchRepository } from './domain/repositories/membership-branch.repository.js';
import { PrismaMembershipBranchRepository } from './infrastructure/prisma-membership-branch.repository.js';
import { ListOrganizationUsersUseCase } from './application/use-case/list-organization-users.use-case.js';
import { OrganizationUserController } from './presentation/http/organization-user.controller.js';
import { OrganizationUserAccessGuard } from './presentation/http/guards/organization-user-access.guard.js';
import { MembershipRoleController } from './presentation/http/membership-role.controller.js';
import { MembershipRoleAccessGuard } from './presentation/http/guards/membership-role-access.guard.js';
import { MembershipRoleRepository } from './domain/repositories/membership-role.repository.js';
import { PrismaMembershipRoleRepository } from './infrastructure/prisma-membership-role.repository.js';
import { GetMembershipRolesUseCase } from './application/use-case/get-membership-roles.use-case.js';
import { ReplaceMembershipRolesUseCase } from './application/use-case/replace-membership-roles.use-case.js';
import { ResetUserPasswordUseCase } from './application/use-case/reset-user-password.use-case.js';
import { ChangeMembershipStatusUseCase } from './application/use-case/change-membership-status.use-case.js';
import { MembershipStatusRepository } from './domain/repositories/membership-status.repository.js';
import { PrismaMembershipStatusRepository } from './infrastructure/prisma-membership-status.repository.js';

@Module({
  imports: [AuthSecurityModule],
  controllers: [
    UserController,
    ClinicTeamController,
    OrganizationUserController,
    MembershipRoleController,
  ],
  providers: [
    ClinicTeamTokenVerifier,
    ClinicTeamReader,
    ClinicTeamGuard,
    {
      provide: UserRepository,
      useClass: PrismaUserRepository,
    },
    {
      provide: PasswordHasher,
      useClass: BcryptPasswordHasher,
    },
    CreateUserUseCase,
    ListUsersUseCase,
    GetUserUseCase,
    ListOrganizationUsersUseCase,
    OrganizationUserAccessGuard,
    {
      provide: MembershipRoleRepository,
      useClass: PrismaMembershipRoleRepository,
    },
    GetMembershipRolesUseCase,
    ReplaceMembershipRolesUseCase,
    ResetUserPasswordUseCase,
    {
      provide: MembershipStatusRepository,
      useClass: PrismaMembershipStatusRepository,
    },
    ChangeMembershipStatusUseCase,
    {
      provide: MembershipBranchRepository,
      useClass: PrismaMembershipBranchRepository,
    },
    ReplaceMembershipBranchesUseCase,
    MembershipRoleAccessGuard,
  ],
  exports: [UserRepository, PasswordHasher],
})
export class UserModule {}
