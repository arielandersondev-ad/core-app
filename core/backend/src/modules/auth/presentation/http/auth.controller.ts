import { Body, Controller, Get, Headers, HttpCode, HttpStatus, Ip, Post, UseGuards } from '@nestjs/common';
import { LoginUseCase, type LoginClientContext } from '../../application/use-case/login.use-case.js';
import { RefreshSessionUseCase } from '../../application/use-case/refresh-session.use-case.js';
import { LogoutUseCase } from '../../application/use-case/logout.use-case.js';
import { ChangeOwnPasswordUseCase } from '../../application/use-case/change-own-password.use-case.js';
import { TOKEN_AUDIENCES } from '../../application/contracts/token-audience.js';
import { lastUsedBranch } from '../../application/services/active-branch.js';
import { LoginDto } from '../dto/login.dto.js';
import { DentistryRefreshTokenDto, RefreshTokenDto, SwitchBranchDto } from '../dto/refresh-token.dto.js';
import { DentistryChangePasswordDto } from '../dto/change-own-password.dto.js';
import { GetCurrentSessionUseCase } from '../../application/use-case/get-current-session.use-case.js';
import { JwtAuthGuard } from './guards/jwt-auth.guard.js';
import { CurrentPrincipal } from './decorators/current-principal.decorator.js';
import type { AuthenticatedPrincipal } from '../../application/contracts/authenticated-principal.js';

const MAX_USER_AGENT_LENGTH = 512;

function clientContext(ip: string | undefined, userAgent: string | undefined): LoginClientContext {
  return {
    ipAddress: ip?.trim() ? ip.trim().slice(0, 64) : null,
    userAgent: userAgent?.trim() ? userAgent.trim().slice(0, MAX_USER_AGENT_LENGTH) : null,
  };
}

@Controller('auth')
export class AuthController {
  constructor(
    private readonly loginUseCase: LoginUseCase,
    private readonly refreshSessionUseCase: RefreshSessionUseCase,
    private readonly logoutUseCase: LogoutUseCase,
    private readonly getCurrentSessionUseCase: GetCurrentSessionUseCase,
    private readonly changeOwnPasswordUseCase: ChangeOwnPasswordUseCase,
  ) {}

  @Get('me')
  @UseGuards(JwtAuthGuard)
  async me(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    return await this.getCurrentSessionUseCase.execute(principal);
  }

  @Post('login')
  async login(@Body() body: LoginDto, @Ip() ip: string, @Headers('user-agent') userAgent?: string) {
    return await this.loginUseCase.execute(body, TOKEN_AUDIENCES.core, clientContext(ip, userAgent));
  }

  @Post('core/login')
  async loginToCore(@Body() body: LoginDto, @Ip() ip: string, @Headers('user-agent') userAgent?: string) {
    return await this.loginUseCase.execute(body, TOKEN_AUDIENCES.core, clientContext(ip, userAgent));
  }

  @Post('dentistry/login')
  async loginToDentistry(@Body() body: LoginDto, @Ip() ip: string, @Headers('user-agent') userAgent?: string) {
    return await this.loginUseCase.execute(body, TOKEN_AUDIENCES.dentistry, clientContext(ip, userAgent));
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(@Body() body: RefreshTokenDto) {
    return await this.refreshSessionUseCase.execute(body.refresh_token, TOKEN_AUDIENCES.core);
  }

  @Post('dentistry/refresh')
  @HttpCode(HttpStatus.OK)
  async refreshDentistry(@Body() body: DentistryRefreshTokenDto) {
    return await this.refreshSessionUseCase.execute(
      body.refresh_token,
      TOKEN_AUDIENCES.dentistry,
      new Date(),
      lastUsedBranch(body.preferredBranchId, body.preferredBranchUserId),
    );
  }

  /**
   * Cambio de sucursal de Dentistry (HAG-103). Exige el permiso `dentistry:branches:switch`
   * salvo que se pida la primera sucursal asignada. Errores 403 estables:
   * `BRANCH_NOT_ASSIGNED` y `BRANCH_SWITCH_FORBIDDEN`; en ambos casos la sesión no se rota.
   */
  @Post('dentistry/switch-branch')
  @HttpCode(HttpStatus.OK)
  async switchDentistryBranch(
    @Body() body: SwitchBranchDto,
    @Ip() ip: string,
    @Headers('user-agent') userAgent?: string,
  ) {
    return await this.refreshSessionUseCase.execute(
      body.refresh_token,
      TOKEN_AUDIENCES.dentistry,
      new Date(),
      { branchId: body.branchId, strict: true },
      clientContext(ip, userAgent),
    );
  }

  /**
   * Cambio de contraseña propio desde Dentistry (HAG-121). Responde con una sesión nueva:
   * todas las anteriores del usuario, incluida la actual, quedan revocadas. Errores con
   * `code`: 400 `PASSWORD_POLICY`, 401 `INVALID_SESSION` / `INVALID_CURRENT_PASSWORD`,
   * 403 `VERTICAL_ACCESS_DENIED` y 423 `ACCOUNT_LOCKED`.
   */
  @Post('dentistry/password')
  @HttpCode(HttpStatus.OK)
  async changeDentistryPassword(
    @Body() body: DentistryChangePasswordDto,
    @Ip() ip: string,
    @Headers('user-agent') userAgent?: string,
  ) {
    return await this.changeOwnPasswordUseCase.execute(
      {
        refreshToken: body.refresh_token,
        currentPassword: body.currentPassword,
        newPassword: body.newPassword,
        branchPreference: lastUsedBranch(body.preferredBranchId, body.preferredBranchUserId),
      },
      TOKEN_AUDIENCES.dentistry,
      clientContext(ip, userAgent),
    );
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(
    @Body() body: RefreshTokenDto,
    @Ip() ip: string,
    @Headers('user-agent') userAgent?: string,
  ): Promise<void> {
    await this.logoutUseCase.execute(body.refresh_token, new Date(), clientContext(ip, userAgent));
  }

  @Post('logout-all')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  async logoutAll(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Ip() ip: string,
    @Headers('user-agent') userAgent?: string,
  ): Promise<void> {
    await this.logoutUseCase.executeForUser(
      {
        userId: principal.sub,
        organizationId: principal.organizationId,
        membershipId: principal.membershipId,
        sessionId: principal.sessionId,
      },
      new Date(),
      clientContext(ip, userAgent),
    );
  }
}
