import { createHash } from 'node:crypto';
import {
  EVENT_MARKER,
  GoogleCalendarError,
  type CalendarEvent,
  type EventProjection,
  type GoogleCalendarClient,
} from './google-calendar-client.js';

export const MIRROR_TITLE = 'Cita odontológica';
const ACTIVE_STATUSES = ['SCHEDULED', 'CONFIRMED', 'WAITING_ROOM', 'IN_PROGRESS'];
const EVENT_ID = /^(dnt[0-9a-f]{64})([0-9a-f]{2})$/;
const ORIGINAL_START = 'dentistryStart';

type AppointmentMirror = {
  id: string;
  organizationId: string;
  practitionerMembershipId: string | null;
  branchId: string;
  status: string;
  scheduledStartAt: Date;
  scheduledEndAt: Date;
};

export function calendarProjection(
  connection: { id: string; organizationId: string; practitionerMembershipId: string },
  appointments: readonly AppointmentMirror[],
  branchZones: ReadonlyMap<string, string>,
  now: Date,
) {
  const desired = new Map<string, EventProjection>();
  for (const appointment of appointments) {
    const zone = branchZones.get(appointment.branchId);
    if (!zone || appointment.organizationId !== connection.organizationId ||
        appointment.practitionerMembershipId !== connection.practitionerMembershipId ||
        !ACTIVE_STATUSES.includes(appointment.status) || appointment.scheduledStartAt < now) continue;
    const key = 'dnt' + createHash('sha256').update(connection.id + ':' + appointment.id).digest('hex');
    desired.set(key, {
      summary: MIRROR_TITLE,
      start: { dateTime: appointment.scheduledStartAt.toISOString(), timeZone: zone },
      end: { dateTime: appointment.scheduledEndAt.toISOString(), timeZone: zone },
      transparency: 'opaque',
      visibility: 'private',
      extendedProperties: {
        private: {
          [EVENT_MARKER]: connection.id,
          [ORIGINAL_START]: appointment.scheduledStartAt.toISOString(),
        },
      },
    });
  }
  return desired;
}

function owned(event: CalendarEvent, marker: string) {
  return EVENT_ID.test(event.id) && event.extendedProperties?.private?.[EVENT_MARKER] === marker;
}

function differs(remote: CalendarEvent, event: EventProjection) {
  return remote.summary !== event.summary ||
    Date.parse(remote.start?.dateTime ?? '') !== Date.parse(event.start.dateTime) ||
    Date.parse(remote.end?.dateTime ?? '') !== Date.parse(event.end.dateTime) ||
    (remote.start?.timeZone ?? event.start.timeZone) !== event.start.timeZone ||
    (remote.end?.timeZone ?? event.end.timeZone) !== event.end.timeZone ||
    (remote.transparency ?? 'opaque') !== event.transparency ||
    remote.visibility !== event.visibility ||
    Boolean(remote.description || remote.location || remote.attendees?.length);
}

type EventWriter = Pick<GoogleCalendarClient, 'insertEvent' | 'getEvent' | 'updateEvent' | 'deleteEvent'>;

export async function reconcileCalendar(
  client: EventWriter, token: string, calendar: string, marker: string,
  known: readonly CalendarEvent[], desired: ReadonlyMap<string, EventProjection>, now: Date, signal: AbortSignal,
) {
  const existing = new Map<string, CalendarEvent>();
  for (const event of known) {
    if (!owned(event, marker) || event.status === 'cancelled') continue;
    const key = event.id.slice(0, -2);
    if (!desired.has(key)) {
      const original = event.extendedProperties?.private?.[ORIGINAL_START];
      if (Date.parse(original ?? event.start?.dateTime ?? event.start?.date ?? '') >= now.getTime()) {
        await client.deleteEvent(token, calendar, event.id, signal);
      }
    } else if (existing.has(key)) {
      await client.deleteEvent(token, calendar, event.id, signal);
    } else {
      existing.set(key, event);
    }
  }

  for (const [key, event] of desired) {
    const knownEvent = existing.get(key);
    if (knownEvent) {
      if (differs(knownEvent, event)) await client.updateEvent(token, calendar, knownEvent.id, event, signal);
      continue;
    }
    await insertOrRecover(client, token, calendar, marker, key, event, signal);
  }
}

async function insertOrRecover(
  client: EventWriter, token: string, calendar: string, marker: string,
  key: string, event: EventProjection, signal: AbortSignal,
) {
  // Google puede conservar el ID de un evento borrado. Los siguientes IDs
  // también son deterministas para que una respuesta perdida no duplique citas.
  for (let version = 0; version < 256; version++) {
    const id = key + version.toString(16).padStart(2, '0');
    try {
      await client.insertEvent(token, calendar, id, event, signal);
      return;
    } catch (error) {
      if (!(error instanceof GoogleCalendarError) || error.status !== 409) throw error;
    }
    const current = await client.getEvent(token, calendar, id, signal);
    if (!current || current.status === 'cancelled') continue;
    if (!owned(current, marker)) throw new GoogleCalendarError(409);
    if (differs(current, event)) await client.updateEvent(token, calendar, id, event, signal);
    return;
  }
  throw new GoogleCalendarError(409);
}
