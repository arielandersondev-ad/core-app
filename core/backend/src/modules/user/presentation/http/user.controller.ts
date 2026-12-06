import { Body, Controller, Get, Headers, HttpCode, HttpStatus, Param, Post, Query, UseGuards } from "@nestjs/common";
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

@Controller('users')
@UseGuards(JwtAuthGuard, CoreAccessGuard)
export class UserController {
  constructor(
    private readonly createUserUseCase: CreateUserUseCase,
    private readonly listUsersUseCase: ListUsersUseCase,
    private readonly resetUserPasswordUseCase: ResetUserPasswordUseCase,
  ){}

  @Get()
  @RequireCoreAccess('users:read')
  listUsers(@Query() query: ListUsersQueryDto) {
    return this.listUsersUseCase.execute(query);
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
}
