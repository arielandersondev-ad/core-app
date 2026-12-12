import type { GoogleCalendarConfig } from '../../config/google-calendar-env.js';
import { CALENDAR_SCOPE } from './google-calendar-oauth.js';

const CALENDAR_API = 'https://www.googleapis.com/calendar/v3';
const TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const USERINFO_ENDPOINT = 'https://openidconnect.googleapis.com/v1/userinfo';
export const EVENT_MARKER = 'dentistryMirror';

type Tokens = { access_token?: string; refresh_token?: string; scope?: string; error?: string };
export type EventTime = { dateTime: string; timeZone: string };
export type CalendarEvent = {
  id: string;
  status?: string;
  summary?: string;
  description?: string;
  location?: string;
  start?: Partial<EventTime> & { date?: string };
  end?: Partial<EventTime>;
  attendees?: Array<unknown>;
  transparency?: string;
  visibility?: string;
  extendedProperties?: { private?: Record<string, string> };
};
export type EventProjection = {
  summary: string;
  start: EventTime;
  end: EventTime;
  transparency: 'opaque';
  visibility: 'private';
  extendedProperties: { private: Record<string, string> };
};

export class GoogleCalendarError extends Error {
  constructor(
    readonly status: number,
    readonly reconnect = false,
    readonly calendarMissing = false,
  ) {
    super('La solicitud a Google Calendar no pudo completarse.');
  }
}

export class GoogleCalendarClient {
  constructor(private readonly config: GoogleCalendarConfig, private readonly request = fetch) {}

  private async token(body: Record<string, string>, deadline?: AbortSignal): Promise<Tokens> {
    const response = await this.request(TOKEN_ENDPOINT, {
      method: 'POST',
      body: new URLSearchParams({
        ...body,
        client_id: this.config.clientId,
        client_secret: this.config.clientSecret,
      }),
      redirect: 'error',
      signal: this.signal(deadline),
    });
    const tokens = await response.json() as Tokens;
    if (!response.ok || !tokens.access_token) {
      throw new GoogleCalendarError(response.status, tokens.error === 'invalid_grant');
    }
    return tokens;
  }

  async authorize(code: string, verifier: string) {
    const tokens = await this.token({
      grant_type: 'authorization_code',
      code,
      code_verifier: verifier,
      redirect_uri: this.config.redirectUri,
    });
    if (!tokens.scope?.split(' ').includes(CALENDAR_SCOPE)) {
      throw new GoogleCalendarError(403, true);
    }
    const account = await this.json<{ sub: string; email: string }>(USERINFO_ENDPOINT, tokens.access_token!);
    if (!account.sub || !account.email) throw new GoogleCalendarError(502);
    return { subject: account.sub, email: account.email, refreshToken: tokens.refresh_token };
  }

  async refresh(refreshToken: string, deadline: AbortSignal) {
    const tokens = await this.token({ grant_type: 'refresh_token', refresh_token: refreshToken }, deadline);
    return tokens.access_token!;
  }

  async createCalendar(token: string, deadline: AbortSignal) {
    const calendar = await this.json<{ id: string }>(CALENDAR_API + '/calendars', token, deadline, {
      method: 'POST',
      body: JSON.stringify({ summary: 'Mis citas de Dentistry' }),
    });
    if (!calendar.id) throw new GoogleCalendarError(502);
    return calendar.id;
  }

  async listEvents(token: string, calendar: string, marker: string, deadline: AbortSignal) {
    const events: CalendarEvent[] = [];
    const query = new URLSearchParams({
      privateExtendedProperty: EVENT_MARKER + '=' + marker,
      maxResults: '2500',
      fields: 'nextPageToken,items(id,status,summary,description,location,start,end,attendees,transparency,visibility,extendedProperties)',
    });
    do {
      const page = await this.json<{ items?: CalendarEvent[]; nextPageToken?: string }>(
        this.eventsUrl(calendar) + '?' + query, token, deadline,
      ).catch((error: unknown) => {
        if (error instanceof GoogleCalendarError && [404, 410].includes(error.status)) {
          throw new GoogleCalendarError(error.status, true, true);
        }
        throw error;
      });
      events.push(...(page.items ?? []));
      if (!page.nextPageToken) return events;
      query.set('pageToken', page.nextPageToken);
    } while (!deadline.aborted);
    throw deadline.reason;
  }

  async getEvent(token: string, calendar: string, id: string, deadline: AbortSignal) {
    try {
      return await this.json<CalendarEvent>(this.eventUrl(calendar, id), token, deadline);
    } catch (error) {
      if (error instanceof GoogleCalendarError && [404, 410].includes(error.status)) return null;
      throw error;
    }
  }

  async insertEvent(token: string, calendar: string, id: string, event: EventProjection, deadline: AbortSignal) {
    await this.json(this.eventsUrl(calendar), token, deadline, {
      method: 'POST', body: JSON.stringify({ id, ...event }),
    });
  }

  async updateEvent(token: string, calendar: string, id: string, event: EventProjection, deadline: AbortSignal) {
    await this.json(this.eventUrl(calendar, id), token, deadline, {
      method: 'PUT', body: JSON.stringify(event),
    });
  }

  async deleteEvent(token: string, calendar: string, id: string, deadline: AbortSignal) {
    try {
      await this.send(this.eventUrl(calendar, id), token, deadline, { method: 'DELETE' });
    } catch (error) {
      if (!(error instanceof GoogleCalendarError) || ![404, 410].includes(error.status)) throw error;
    }
  }

  private eventsUrl(calendar: string) {
    return CALENDAR_API + '/calendars/' + encodeURIComponent(calendar) + '/events';
  }

  private eventUrl(calendar: string, id: string) {
    return this.eventsUrl(calendar) + '/' + encodeURIComponent(id);
  }

  private signal(deadline?: AbortSignal) {
    const timeout = AbortSignal.timeout(7_000);
    return deadline ? AbortSignal.any([timeout, deadline]) : timeout;
  }

  private async json<T>(url: string, token: string, deadline?: AbortSignal, init?: RequestInit): Promise<T> {
    const response = await this.send(url, token, deadline, init);
    return await response.json() as T;
  }

  private async send(url: string, token: string, deadline?: AbortSignal, init?: RequestInit) {
    const response = await this.request(url, {
      ...init,
      headers: {
        Authorization: 'Bearer ' + token,
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      },
      redirect: 'error',
      signal: this.signal(deadline),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new GoogleCalendarError(response.status, response.status === 401);
    }
    return response;
  }
}
