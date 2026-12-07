import {
  COMMAND_CATALOG,
  type ActionIntent,
  type CommandIntent,
  type SlotName,
} from '../domain/command-catalog.js';
import { isValidCivilDate, shortDateLabel } from './civil-calendar.js';

/**
 * Post-proceso determinista de la salida del modelo (HAG-148). El modelo solo
 * propone; aquí se decide qué llega al frontend. Todo lo inválido se convierte
 * en null y los slots ajenos a la acción elegida se descartan.
 */

export type SlotValue = string | number | null;
export type CommandSlots = Partial<Record<SlotName, SlotValue>>;
export type InterpretedCommand = { intent: CommandIntent; slots: CommandSlots };

const DOCUMENT_NUMBER = /^\d{5,10}[A-Z0-9]{0,3}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const EMAIL = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;
const MAX_NAME_LENGTH = 100;
const MAX_REASON_LENGTH = 200;
const MAX_EMAIL_LENGTH = 254;

function asText(value: unknown): string | null {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return typeof value === 'string' ? value : null;
}

/** Recorta, colapsa espacios y limita la longitud; vacío → null. */
export function normalizeFreeText(value: unknown, maxLength: number): string | null {
  const text = asText(value)?.replace(/\s+/g, ' ').trim();
  return text ? text.slice(0, maxLength).trim() : null;
}

/** "91 67 738" → "9167738"; "9.167.738-lp" → "9167738LP". */
export function normalizeDocumentNumber(value: unknown): string | null {
  const compact = asText(value)?.replace(/[^0-9A-Za-z]/g, '').toUpperCase() ?? '';
  return DOCUMENT_NUMBER.test(compact) ? compact : null;
}

/** Fecha válida de hoy en adelante (`today` en la zona de la sucursal). */
export function normalizeFutureDate(value: unknown, today: string): string | null {
  const date = asText(value)?.trim() ?? '';
  return isValidCivilDate(date) && date >= today ? date : null;
}

/** Fecha válida que no esté en el futuro. */
export function normalizePastDate(value: unknown, today: string): string | null {
  const date = asText(value)?.trim() ?? '';
  return isValidCivilDate(date) && date <= today ? date : null;
}

export function normalizeTime(value: unknown): string | null {
  const time = asText(value)?.trim() ?? '';
  return TIME.test(time) ? time : null;
}

export function normalizeDurationMinutes(value: unknown): number | null {
  const number = typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value) : value;
  return typeof number === 'number' && Number.isInteger(number) && number >= 5 && number <= 480
    ? number
    : null;
}

export function normalizePhone(value: unknown): string | null {
  const digits = asText(value)?.replace(/\D/g, '') ?? '';
  return digits.length >= 7 && digits.length <= 15 ? digits : null;
}

export function normalizeEmail(value: unknown): string | null {
  const email = asText(value)?.trim().toLowerCase() ?? '';
  return email.length <= MAX_EMAIL_LENGTH && EMAIL.test(email) ? email : null;
}

export function normalizeSlot(name: SlotName, value: unknown, today: string): SlotValue {
  switch (name) {
    case 'documentNumber':
      return normalizeDocumentNumber(value);
    case 'date':
      return normalizeFutureDate(value, today);
    case 'birthDate':
      return normalizePastDate(value, today);
    case 'time':
      return normalizeTime(value);
    case 'durationMinutes':
      return normalizeDurationMinutes(value);
    case 'phone':
      return normalizePhone(value);
    case 'email':
      return normalizeEmail(value);
    case 'reason':
      return normalizeFreeText(value, MAX_REASON_LENGTH);
    case 'patientName':
    case 'practitionerName':
    case 'firstName':
    case 'lastName':
      return normalizeFreeText(value, MAX_NAME_LENGTH);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Aplica las reglas a la salida cruda del modelo. Una acción no permitida (o
 * desconocida) se convierte en `unknown` sin slots; para una acción válida se
 * devuelven exactamente sus slots, con null en los ausentes o inválidos.
 */
export function normalizeCommand(
  raw: unknown,
  allowed: readonly ActionIntent[],
  today: string,
): InterpretedCommand {
  const output = isRecord(raw) ? raw : {};
  const intent = allowed.find((candidate) => candidate === output.intent);
  if (!intent) return { intent: 'unknown', slots: {} };
  const rawSlots = isRecord(output.slots) ? output.slots : {};
  const slots: CommandSlots = {};
  for (const name of COMMAND_CATALOG[intent].slots) {
    slots[name] = normalizeSlot(name, rawSlots[name], today);
  }
  return { intent, slots };
}

/** Resumen corto en español construido por código, nunca por el modelo. */
export function summarizeCommand(command: InterpretedCommand): string {
  if (command.intent === 'unknown') {
    return 'No entendí una acción disponible. Prueba, por ejemplo: "Crear cita para Ana mañana a las 10".';
  }
  const slots = command.slots;
  const text = (name: SlotName) => {
    const value = slots[name];
    return value === null || value === undefined ? null : String(value);
  };
  const fullName = [text('firstName'), text('lastName')].filter(Boolean).join(' ') || null;
  const date = text('date');
  const birthDate = text('birthDate');
  const duration = text('durationMinutes');
  const practitioner = text('practitionerName');
  const document = text('documentNumber');
  const parts = [
    COMMAND_CATALOG[command.intent].label,
    text('patientName') ?? fullName,
    document && `CI ${document}`,
    date && shortDateLabel(date),
    text('time'),
    duration && `${duration} min`,
    practitioner && `con ${practitioner}`,
    text('reason'),
    text('phone') && `tel. ${text('phone')}`,
    text('email'),
    birthDate && `nac. ${shortDateLabel(birthDate, true)}`,
  ].filter((part): part is string => Boolean(part));
  return `Entendí: ${parts.join(' · ')}`;
}
