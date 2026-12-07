import { Body, Controller, Get, HttpCode, HttpStatus, Post, Query, UseGuards } from '@nestjs/common';
import { IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { DevTokenExchangeGuard } from './dev-token-exchange.guard.js';
import { DevTokenExchangeUseCase } from './dev-token-exchange.use-case.js';
import { RateLimit } from '../../common/http/rate-limit/rate-limit.guard.js';
import { AUTH_RATE_LIMITS } from '../auth/presentation/http/auth-rate-limits.js';

class DevUsersQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}

class DevTokenExchangeDto {
  @IsUUID('all')
  userId: string;

  @IsOptional()
  @IsUUID('all')
  preferredBranchId?: string;
}

/** Solo existe en desarrollo y con el secreto de canje configurado (ver `DevAuthModule`). */
@Controller('dev/auth')
@UseGuards(DevTokenExchangeGuard)
@RateLimit(AUTH_RATE_LIMITS.devExchange)
export class DevAuthController {
  constructor(private readonly exchange: DevTokenExchangeUseCase) {}

  @Get('users')
  users(@Query() query: DevUsersQueryDto) {
    return this.exchange.listUsers(query.search);
  }

  @Post('dentistry-token')
  @HttpCode(HttpStatus.OK)
  dentistryToken(@Body() body: DevTokenExchangeDto) {
    return this.exchange.exchange(body.userId, new Date(), body.preferredBranchId);
  }
}
