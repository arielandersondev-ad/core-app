import {
  ConflictException, ForbiddenException, Injectable, ServiceUnavailableException,
} from '@nestjs/common';
import { env } from '../../config/env.js';
import type { DentistryPrincipal } from '../auth/application/contracts/dentistry-principal.js';
import { GoogleCalendarClient, GoogleCalendarError } from './google-calendar-client.js';
import { calendarAuthorization, readCalendarAuthorizationState, sealGoogleValue, type CalendarOwner } from './google-calendar-oauth.js';
import { GoogleCalendarStore, type CalendarConnection } from './google-calendar-store.js';

function ownerOf(principal: DentistryPrincipal) {
  return { organizationId: principal.organizationId, practitionerMembershipId: principal.membershipId };
}

function pendingCleanup(connection: CalendarConnection | null) {
  return connection?.status === 'RECONNECT_REQUIRED' && connection.removeUpcomingEvents ? connection.id : undefined;
}

@Injectable()
export class GoogleCalendarService {
  constructor(private readonly store: GoogleCalendarStore) {}

  async status(principal: DentistryPrincipal) {
    if (!env.googleCalendar) return { available: false };
    const owner = ownerOf(principal);
    const [connection, access] = await Promise.all([this.store.connection(owner), this.store.access(owner)]);
    return {
      available: Boolean(connection || access.allowed),
      status: connection?.status ?? 'DISCONNECTED',
      accountEmail: connection?.googleAccountEmail ?? null,
      lastSyncedAt: connection?.lastSyncedAt?.toISOString() ?? null,
      errorCode: connection?.lastErrorCode ?? null,
      cleanupPending: connection?.removeUpcomingEvents ?? false,
      pauseReason: connection && !access.allowed && connection.status !== 'DISCONNECTING' ? access.reason : null,
    };
  }

  async start(principal: DentistryPrincipal) {
    const config = this.config();
    const owner = ownerOf(principal);
    const existing = await this.store.connection(owner);
    if (existing?.status === 'DISCONNECTING') throw new ConflictException('La desconexión está en curso.');
    const cleanupConnectionId = pendingCleanup(existing);
    if (!cleanupConnectionId) await this.requireAccess(owner);
    return calendarAuthorization(config, owner, Date.now(), cleanupConnectionId);
  }

  async complete(principal: DentistryPrincipal, code: string, state: string) {
    const config = this.config();
    const owner = ownerOf(principal);
    const { verifier, cleanupConnectionId } = readCalendarAuthorizationState(config, owner, state, Date.now());
    const existing = await this.store.connection(owner);
    if (existing?.status === 'DISCONNECTING' || cleanupConnectionId !== pendingCleanup(existing)) {
      throw new ConflictException('El estado de la conexión cambió. Vuelve a intentarlo desde Mi perfil.');
    }
    if (!cleanupConnectionId) await this.requireAccess(owner);
    let account;
    try {
      account = await new GoogleCalendarClient(config).authorize(code, verifier);
    } catch (error) {
      if (error instanceof GoogleCalendarError && error.status === 403) {
        throw new ForbiddenException('Concede el permiso de Google Calendar para completar la conexión.');
      }
      throw new ServiceUnavailableException('Google no completó la conexión. Vuelve a intentarlo.');
    }
    if (!cleanupConnectionId) await this.requireAccess(owner);
    const result = await this.store.save(owner, {
      subject: account.subject,
      email: account.email,
      ciphertext: account.refreshToken ? sealGoogleValue(config, owner, 'refresh', account.refreshToken) : undefined,
    }, cleanupConnectionId);
    if (result === 'different-account') {
      throw new ConflictException({ code: 'GOOGLE_CALENDAR_ACCOUNT_MISMATCH', message: 'Selecciona la cuenta ya vinculada.' });
    }
    if (result === 'missing-refresh-token') throw new ConflictException('Google no concedió acceso para sincronizar en segundo plano.');
    if (result === 'busy') throw new ConflictException('Hay una operación en curso. Inténtalo nuevamente.');
  }

  async resync(principal: DentistryPrincipal) {
    this.config();
    const owner = ownerOf(principal);
    await this.requireAccess(owner);
    if (!await this.store.requestSync(owner)) {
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

  private async requireAccess(owner: CalendarOwner) {
    const access = await this.store.access(owner);
    if (access.allowed) return;
    if (access.reason === 'PLAN_NOT_INCLUDED') {
      throw new ForbiddenException({
        statusCode: 403,
        code: 'MODULE_NOT_IN_PLAN',
        module: 'googleCalendar',
        message: 'El plan vigente de tu organización no incluye la sincronización con Google Calendar.',
      });
    }
    throw new ForbiddenException('Solo los profesionales con acceso a la agenda pueden conectar Google Calendar.');
  }
}
