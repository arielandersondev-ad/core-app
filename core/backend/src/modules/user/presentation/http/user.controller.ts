import { Body, Controller, Get, Headers, HttpCode, HttpStatus, Param, Post, Put, Query, UseGuards } from "@nestjs/common";
import { CreateUserUseCase } from "../../application/use-case/create-user.use-case.js";
import { CreateUserDto } from "../dto/create-user.dto.js";
import { ListUsersUseCase } from '../../application/use-case/list-users.use-case.js';
import { ListUsersQueryDto } from '../dto/list-users.query.dto.js';
import { RequireCoreAccess } from "../../../auth/presentation/http/decorators/require-core-access.decorator.js";
import { JwtAuthGuard } from '../../../auth/presentation/http/guards/jwt-auth.guard.js';
import { CoreAccessGuard } from '../../../auth/presentation/http/guards/core-access.guard.js';
import { CurrentPrincipal } from '../../../auth/presentation/http/decorators/current-principal.decorator.js';
import { clientContext } from '../../../auth/presentation/http/client-context.js';
import { AUTH_RATE_LIMITS } from '../../../auth/presentation/http/auth-rate-limits.js';
import { ClientIp } from '../../../../common/http/client-ip.js';
import { RateLimit } from '../../../../common/http/rate-limit/rate-limit.guard.js';
import type { AuthenticatedPrincipal } from '../../../auth/application/contracts/authenticated-principal.js';
import { ResetUserPasswordUseCase } from '../../application/use-case/reset-user-password.use-case.js';
import { ResetUserPasswordDto, UserIdParamsDto } from '../dto/reset-user-password.dto.js';
import { ChangeMembershipStatusUseCase } from '../../application/use-case/change-membership-status.use-case.js';
import { MembershipStatusChangeDto, MembershipStatusParamsDto } from '../dto/membership-status.dto.js';
import type { MembershipStatusAction } from '../../domain/entities/membership-status.js';
import { GetUserUseCase } from '../../application/use-case/get-user.use-case.js';
import { ReplaceMembershipBranchesUseCase } from '../../application/use-case/replace-membership-branches.use-case.js';
import { ReplaceMembershipBranchesDto } from '../dto/replace-membership-branches.dto.js';

@Controller('users')
@UseGuards(JwtAuthGuard, CoreAccessGuard)
export class UserController {
  constructor(
    private readonly createUserUseCase: CreateUserUseCase,
    private readonly listUsersUseCase: ListUsersUseCase,
    private readonly resetUserPasswordUseCase: ResetUserPasswordUseCase,
    private readonly changeMembershipStatusUseCase: ChangeMembershipStatusUseCase,
    private readonly getUserUseCase: GetUserUseCase,
    private readonly replaceMembershipBranchesUseCase: ReplaceMembershipBranchesUseCase,
  ){}

  @Get()
  @RequireCoreAccess('users:read')
  listUsers(@Query() query: ListUsersQueryDto) {
    return this.listUsersUseCase.execute(query);
  }

  /** Un usuario con la forma de la lista (HAG-141). 404 `USER_NOT_FOUND`. */
  @Get(':userId')
  @RequireCoreAccess('users:read')
  getUser(@Param() params: UserIdParamsDto) {
    return this.getUserUseCase.execute(params.userId);
  }

  @Post('create')
  @RequireCoreAccess('users:create')
  async createUser(@Body() data: CreateUserDto) {
    return this.createUserUseCase.execute(data);
  }

  /**
   * Restablece la contraseña de otra persona (HAG-122) y revoca todas sus sesiones.
   * Errores con `code`: 400 `PASSWORD_POLICY`, 403 `PASSWORD_RESET_SELF` /
   * `PASSWORD_RESET_FORBIDDEN` (administrador de Core sin `roles:update`), 404 `USER_NOT_FOUND`.
   */
  @Post(':userId/password-reset')
  @RequireCoreAccess('users:password:reset')
  @RateLimit(AUTH_RATE_LIMITS.passwordReset)
  @HttpCode(HttpStatus.NO_CONTENT)
  async resetPassword(
    @Param() params: UserIdParamsDto,
    @Body() body: ResetUserPasswordDto,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @ClientIp() ip: string | null,
    @Headers('user-agent') userAgent?: string,
  ): Promise<void> {
    await this.resetUserPasswordUseCase.execute(
      { targetUserId: params.userId, newPassword: body.newPassword, actor: principal },
      clientContext(ip, userAgent),
    );
  }

  /*
   * Suspender, reactivar y dar de baja la membresía de un usuario en una organización
   * (HAG-130). Errores con `code`: 403 `MEMBERSHIP_CHANGE_SELF` / `MEMBERSHIP_CHANGE_FORBIDDEN`
   * (administrador de Core sin `roles:update`), 404 `MEMBERSHIP_NOT_FOUND`,
   * 409 `LAST_ORGANIZATION_OWNER` / `MEMBERSHIP_STATUS_CONFLICT` / `USER_HAS_ACTIVE_MEMBERSHIP`.
   */

  @Post(':userId/memberships/:organizationId/suspend')
  @RequireCoreAccess('users:update')
  @HttpCode(HttpStatus.OK)
  suspendMembership(
    @Param() params: MembershipStatusParamsDto,
    @Body() body: MembershipStatusChangeDto,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @ClientIp() ip: string | null,
    @Headers('user-agent') userAgent?: string,
  ) {
    return this.changeMembershipStatus('suspend', params, body, principal, ip, userAgent);
  }

  @Post(':userId/memberships/:organizationId/reactivate')
  @RequireCoreAccess('users:update')
  @HttpCode(HttpStatus.OK)
  reactivateMembership(
    @Param() params: MembershipStatusParamsDto,
    @Body() body: MembershipStatusChangeDto,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @ClientIp() ip: string | null,
    @Headers('user-agent') userAgent?: string,
  ) {
    return this.changeMembershipStatus('reactivate', params, body, principal, ip, userAgent);
  }

  @Post(':userId/memberships/:organizationId/remove')
  @RequireCoreAccess('users:update')
  @HttpCode(HttpStatus.OK)
  removeMembership(
    @Param() params: MembershipStatusParamsDto,
    @Body() body: MembershipStatusChangeDto,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @ClientIp() ip: string | null,
    @Headers('user-agent') userAgent?: string,
  ) {
    return this.changeMembershipStatus('remove', params, body, principal, ip, userAgent);
  }

  /**
   * Reemplaza las sucursales asignadas a la membresía (HAG-144). Errores con `code`:
   * 400 `BRANCH_REQUIRED` / `INVALID_BRANCH` / `BRANCH_INACTIVE`, 403 `MEMBERSHIP_CHANGE_SELF` /
   * `MEMBERSHIP_CHANGE_FORBIDDEN`, 404 `MEMBERSHIP_NOT_FOUND`.
   */
  @Put(':userId/memberships/:organizationId/branches')
  @RequireCoreAccess('users:update')
  replaceMembershipBranches(
    @Param() params: MembershipStatusParamsDto,
    @Body() body: ReplaceMembershipBranchesDto,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @ClientIp() ip: string | null,
    @Headers('user-agent') userAgent?: string,
  ) {
    return this.replaceMembershipBranchesUseCase.execute(
      {
        organizationId: params.organizationId,
        targetUserId: params.userId,
        branchIds: body.branchIds,
        actor: principal,
      },
      clientContext(ip, userAgent),
    );
  }

  private changeMembershipStatus(
    action: MembershipStatusAction,
    params: MembershipStatusParamsDto,
    body: MembershipStatusChangeDto,
    principal: AuthenticatedPrincipal,
    ip: string | null,
    userAgent: string | undefined,
  ) {
    return this.changeMembershipStatusUseCase.execute(
      {
        action,
        organizationId: params.organizationId,
        targetUserId: params.userId,
        reason: body.reason ?? null,
        actor: principal,
      },
      clientContext(ip, userAgent),
    );
  }
}
