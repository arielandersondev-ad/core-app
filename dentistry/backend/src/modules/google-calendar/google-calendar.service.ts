import {
  ConflictException, ForbiddenException, Injectable, ServiceUnavailableException,
} from '@nestjs/common';
import { env } from '../../config/env.js';
import type { DentistryPrincipal } from '../auth/application/contracts/dentistry-principal.js';
import { GoogleCalendarClient, GoogleCalendarError } from './google-calendar-client.js';
import { calendarAuthorization, oauthVerifier, sealGoogleValue } from './google-calendar-oauth.js';
import { GoogleCalendarStore } from './google-calendar-store.js';

function ownerOf(principal: DentistryPrincipal) {
  return { organizationId: principal.organizationId, practitionerMembershipId: principal.membershipId };
}

@Injectable()
export class GoogleCalendarService {
  constructor(private readonly store: GoogleCalendarStore) {}

  async status(principal: DentistryPrincipal) {
    if (!env.googleCalendar) return { available: false };
    const owner = ownerOf(principal);
    const connection = await this.store.connection(owner);
    return {
      available: Boolean(connection || await this.store.branches(owner).then((ids) => ids.length)),
      status: connection?.status ?? 'DISCONNECTED',
      accountEmail: connection?.googleAccountEmail ?? null,
      lastSyncedAt: connection?.lastSyncedAt?.toISOString() ?? null,
      errorCode: connection?.lastErrorCode ?? null,
      cleanupPending: connection?.removeUpcomingEvents ?? false,
    };
  }

  async start(principal: DentistryPrincipal) {
    const config = this.config();
    const owner = ownerOf(principal);
    const existing = await this.store.connection(owner);
    if (!existing?.removeUpcomingEvents) await this.requirePractitioner(principal);
    if (existing?.status === 'DISCONNECTING') throw new ConflictException('La desconexión está en curso.');
    return calendarAuthorization(config, owner, Date.now());
  }

  async complete(principal: DentistryPrincipal, code: string, state: string) {
    const config = this.config();
    const owner = ownerOf(principal);
    const verifier = oauthVerifier(config, owner, state, Date.now());
    const existing = await this.store.connection(owner);
    if (!existing?.removeUpcomingEvents) await this.requirePractitioner(principal);
    let account;
    try {
      account = await new GoogleCalendarClient(config).authorize(code, verifier);
    } catch (error) {
      if (error instanceof GoogleCalendarError && error.status === 403) {
        throw new ForbiddenException('Concede el permiso de Google Calendar para completar la conexión.');
      }
      throw new ServiceUnavailableException('Google no completó la conexión. Vuelve a intentarlo.');
    }
    const result = await this.store.save(owner, {
      subject: account.subject,
      email: account.email,
      ciphertext: account.refreshToken ? sealGoogleValue(config, owner, 'refresh', account.refreshToken) : undefined,
    });
    if (result === 'different-account') {
      throw new ConflictException({ code: 'GOOGLE_CALENDAR_ACCOUNT_MISMATCH', message: 'Selecciona la cuenta ya vinculada.' });
    }
    if (result === 'missing-refresh-token') throw new ConflictException('Google no concedió acceso para sincronizar en segundo plano.');
    if (result === 'busy') throw new ConflictException('Hay una operación en curso. Inténtalo nuevamente.');
  }

  async resync(principal: DentistryPrincipal) {
    this.config();
    await this.requirePractitioner(principal);
    if (!await this.store.requestSync(ownerOf(principal))) {
      throw new ConflictException('Conecta Google Calendar antes de sincronizar.');
    }
  }

  async disconnect(principal: DentistryPrincipal, removeUpcomingEvents: boolean) {
    this.config();
    await this.store.requestDisconnect(ownerOf(principal), removeUpcomingEvents);
  }

  private config() {
    if (!env.googleCalendar) throw new ServiceUnavailableException('Google Calendar no está configurado.');
    return env.googleCalendar;
  }

  private async requirePractitioner(principal: DentistryPrincipal) {
    if (!(await this.store.branches(ownerOf(principal))).length) {
      throw new ForbiddenException('Solo los profesionales con acceso a la agenda pueden conectar Google Calendar.');
    }
  }
}
