import { Body, Controller, Get, HttpCode, Post, UseGuards } from '@nestjs/common';
import { IsBoolean, IsString, Length, Matches } from 'class-validator';
import type { DentistryPrincipal } from '../auth/application/contracts/dentistry-principal.js';
import { CurrentPrincipal } from '../auth/presentation/http/decorators/current-principal.decorator.js';
import { DentistryJwtGuard } from '../auth/presentation/http/guards/dentistry-jwt.guard.js';
import { GoogleCalendarService } from './google-calendar.service.js';

class OAuthCallbackDto {
  @IsString()
  @Length(1, 2048)
  code!: string;

  @IsString()
  @Length(16, 2048)
  @Matches(/^[\w-]+$/)
  state!: string;
}

class DisconnectDto {
  @IsBoolean()
  removeUpcomingEvents!: boolean;
}

@Controller('integrations/google-calendar')
@UseGuards(DentistryJwtGuard)
export class GoogleCalendarController {
  constructor(private readonly calendar: GoogleCalendarService) {}

  @Get()
  status(@CurrentPrincipal() principal: DentistryPrincipal) {
    return this.calendar.status(principal);
  }

  @Post('authorize')
  @HttpCode(200)
  authorize(@CurrentPrincipal() principal: DentistryPrincipal) {
    return this.calendar.start(principal);
  }

  @Post('callback')
  @HttpCode(204)
  complete(@CurrentPrincipal() principal: DentistryPrincipal, @Body() input: OAuthCallbackDto) {
    return this.calendar.complete(principal, input.code, input.state);
  }

  @Post('sync')
  @HttpCode(200)
  async sync(@CurrentPrincipal() principal: DentistryPrincipal) {
    await this.calendar.resync(principal);
    return { accepted: true };
  }

  @Post('disconnect')
  @HttpCode(200)
  async disconnect(@CurrentPrincipal() principal: DentistryPrincipal, @Body() input: DisconnectDto) {
    await this.calendar.disconnect(principal, input.removeUpcomingEvents);
    return { accepted: true };
  }
}
