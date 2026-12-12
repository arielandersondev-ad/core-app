import { Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { env } from '../../config/env.js';
import { GoogleCalendarClient, GoogleCalendarError } from './google-calendar-client.js';
import { openGoogleValue } from './google-calendar-oauth.js';
import { calendarProjection, reconcileCalendar } from './google-calendar-reconciliation.js';
import { GoogleCalendarStore, type CalendarConnection } from './google-calendar-store.js';

const POLL_MS = 5_000;
const INTERVAL_MS = 120_000;

@Injectable()
export class GoogleCalendarWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(GoogleCalendarWorker.name);
  private timer?: ReturnType<typeof setInterval>;
  private active?: Promise<void>;
  private readonly shutdown = new AbortController();

  constructor(private readonly store: GoogleCalendarStore) {}

  onApplicationBootstrap() {
    if (!env.googleCalendar) return;
    this.timer = setInterval(() => {
      this.active ??= this.tick().catch(() => {
        this.logger.warn('No se pudo procesar la cola de Google Calendar.');
      }).finally(() => { this.active = undefined; });
    }, POLL_MS);
    this.timer.unref();
  }

  async onModuleDestroy() {
    clearInterval(this.timer);
    this.shutdown.abort();
    await this.active;
  }

  private async tick() {
    const config = env.googleCalendar;
    if (!config) return;
    const connection = await this.store.claim(new Date());
    if (!connection) return;
    const next = () => new Date(Date.now() + INTERVAL_MS);
    try {
      const signal = AbortSignal.any([AbortSignal.timeout(65_000), this.shutdown.signal]);
      const client = new GoogleCalendarClient(config);
      if (connection.status === 'DISCONNECTING' &&
          (!connection.removeUpcomingEvents || !connection.calendarReference)) {
        await this.store.remove(connection);
        return;
      }
      if (connection.status !== 'DISCONNECTING' && !(await this.store.access(connection)).allowed) {
        await this.store.finish(connection, next(), { lastErrorCode: null });
        return;
      }
      const secret = openGoogleValue(config, connection, 'refresh', connection.refreshTokenCiphertext);
      const token = await client.refresh(secret, signal);
      if (connection.status === 'DISCONNECTING') {
        await this.reconcile(client, token, connection, connection.calendarReference!, signal, true);
        await this.store.remove(connection);
        return;
      }

      let calendar = connection.calendarReference;
      if (!calendar) {
        calendar = await client.createCalendar(token, signal);
        if (!await this.store.setCalendar(connection, calendar)) return;
      }
      const synced = await this.reconcile(client, token, connection, calendar, signal, false);
      await this.store.finish(connection, next(), {
        lastSyncedAt: synced ? new Date() : undefined,
        lastErrorCode: null,
      });
    } catch (error) {
      const missing = error instanceof GoogleCalendarError && error.calendarMissing;
      if (missing && connection.status === 'DISCONNECTING') {
        await this.store.remove(connection);
        return;
      }
      const reconnect = missing || (error instanceof GoogleCalendarError && error.reconnect);
      await this.store.finish(connection, next(), {
        reconnect,
        clearCalendar: missing,
        lastErrorCode: reconnect ? 'RECONNECT_REQUIRED' : 'SYNC_RETRYING',
      });
    }
  }

  private async reconcile(
    client: GoogleCalendarClient, token: string, connection: CalendarConnection,
    calendar: string, signal: AbortSignal, removeOnly: boolean,
  ) {
    const existing = await client.listEvents(token, calendar, connection.id, signal);
    const now = new Date();
    if (removeOnly) {
      await reconcileCalendar(client, token, calendar, connection.id, existing, new Map(), now, signal);
      return true;
    }
    const access = await this.store.access(connection);
    if (!access.allowed) return false;
    const { appointments, branchZones } = await this.store.upcoming(connection, access.branchIds, now);
    const desired = calendarProjection(connection, appointments, branchZones, now);
    await reconcileCalendar(client, token, calendar, connection.id, existing, desired, now, signal);
    return true;
  }
}
