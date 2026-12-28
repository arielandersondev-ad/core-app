import { FDI_TOOTH_PATTERN } from '../../clinical-encounter/domain/entities/clinical-encounter.entity.js';
import {
  COMMAND_CATALOG,
  type ActionIntent,
  type CommandIntent,
  type SlotName,
} from '../domain/command-catalog.js';
import {
  PAYMENT_METHODS,
  type PaymentMethod,
} from '../../payment/domain/entities/payment.entity.js';
import { addDays, isValidCivilDate, shortDateLabel } from './civil-calendar.js';

/**
 * Post-proceso determinista de la salida del modelo (HAG-148). El modelo solo
 * propone; aquí se decide qué llega al frontend. Todo lo inválido se convierte
 * en null y los slots ajenos a la acción elegida se descartan.
 */

export type RequestedItem = { name: string; quantity: number };
export type SlotValue = string | number | RequestedItem[] | null;
/**
 * Nombre de cada slot en la respuesta. El modelo da el importe en bolivianos
 * (`amount`); el frontend recibe unidades menores enteras (`amountMinor`).
 */
export type ResponseSlotName =
  | Exclude<SlotName, 'amount' | 'price'>
  | 'amountMinor'
  | 'priceMinor';
export type CommandSlots = Partial<Record<ResponseSlotName, SlotValue>>;
export type InterpretedCommand = { intent: CommandIntent; slots: CommandSlots };

const DOCUMENT_NUMBER = /^\d{5,10}[A-Z0-9]{0,3}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const EMAIL = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;
const MAX_NAME_LENGTH = 100;
const MAX_REASON_LENGTH = 200;
const MAX_EMAIL_LENGTH = 254;
/** Tope de un cobro dictado: 1 000 000 Bs (el backend de pagos admite más). */
export const MAX_COMMAND_AMOUNT_MINOR = 100_000_000;
/** Una agenda se puede consultar hasta un año antes o después de hoy. */
const AGENDA_RANGE_DAYS = 366;

export function responseSlotName(name: SlotName): ResponseSlotName {
  if (name === 'price') return 'priceMinor';
  return name === 'amount' ? 'amountMinor' : name;
}

function asText(value: unknown): string | null {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return typeof value === 'string' ? value : null;
}

/** Recorta, colapsa espacios y limita la longitud; vacío → null. */
export function normalizeFreeText(
  value: unknown,
  maxLength: number,
): string | null {
  const text = asText(value)?.replace(/\s+/g, ' ').trim();
  return text ? text.slice(0, maxLength).trim() : null;
}

/** "91 67 738" → "9167738"; "9.167.738-lp" → "9167738LP". */
export function normalizeDocumentNumber(value: unknown): string | null {
  const compact =
    asText(value)
      ?.replace(/[^0-9A-Za-z]/g, '')
      .toUpperCase() ?? '';
  return DOCUMENT_NUMBER.test(compact) ? compact : null;
}

/** Fecha válida de hoy en adelante (`today` en la zona de la sucursal). */
export function normalizeFutureDate(
  value: unknown,
  today: string,
): string | null {
  const date = asText(value)?.trim() ?? '';
  return isValidCivilDate(date) && date >= today ? date : null;
}

/** Fecha válida que no esté en el futuro. */
export function normalizePastDate(
  value: unknown,
  today: string,
): string | null {
  const date = asText(value)?.trim() ?? '';
  return isValidCivilDate(date) && date <= today ? date : null;
}

/** Fecha válida dentro de ±1 año respecto de hoy (la agenda admite días pasados). */
export function normalizeAgendaDate(
  value: unknown,
  today: string,
): string | null {
  const date = asText(value)?.trim() ?? '';
  return isValidCivilDate(date) &&
    date >= addDays(today, -AGENDA_RANGE_DAYS) &&
    date <= addDays(today, AGENDA_RANGE_DAYS)
    ? date
    : null;
}

/**
 * Importe en bolivianos → unidades menores enteras. Admite 200, 200.5,
 * "200", "200,50", "Bs 1.500" o "1 500 bolivianos"; como mucho dos decimales y
 * dentro de 1..MAX_COMMAND_AMOUNT_MINOR. Sin pasar por decimales binarios en
 * el texto.
 */
export function normalizeAmountMinor(value: unknown): number | null {
  let minor: number | null = null;
  if (typeof value === 'number' && Number.isFinite(value)) {
    const scaled = Math.round(value * 100);
    minor = Math.abs(value * 100 - scaled) < 1e-6 ? scaled : null;
  } else if (typeof value === 'string') {
    const compact = value
      .toLowerCase()
      .replace(/bolivianos?|bs\.?/g, '')
      .replace(/\s+/g, '');
    const decimal = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(compact);
    const thousands = /^\d{1,3}([.,])\d{3}(?:\1\d{3})*$/.exec(compact);
    if (decimal) {
      minor =
        Number(decimal[1]) * 100 +
        Number((decimal[2] ?? '').padEnd(2, '0') || '0');
    } else if (thousands) {
      minor = Number(compact.replace(/[.,]/g, '')) * 100;
    }
  }
  return minor !== null &&
    Number.isSafeInteger(minor) &&
    minor >= 1 &&
    minor <= MAX_COMMAND_AMOUNT_MINOR
    ? minor
    : null;
}

const PAYMENT_METHOD_WORDS: ReadonlyArray<[RegExp, PaymentMethod]> = [
  [/^(cash|efectivo|contado|billete)/, 'CASH'],
  [/^(transfer|deposito|banco|bancari)/, 'TRANSFER'],
  [/^(qr|codigo qr|cu ?erre)/, 'QR'],
  [/^(card|tarjeta|debito|credito|pos\b)/, 'CARD'],
];

/** "efectivo" → CASH, "transferencia" → TRANSFER, "QR" → QR, "tarjeta" → CARD; si no, null. */
export function normalizePaymentMethod(value: unknown): PaymentMethod | null {
  const text = asText(value)?.trim() ?? '';
  const upper = text.toUpperCase();
  if ((PAYMENT_METHODS as readonly string[]).includes(upper))
    return upper as PaymentMethod;
  const plain = text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/^(en|con|por|pago|pago en|pago con)\s+/, '');
  return (
    PAYMENT_METHOD_WORDS.find(([pattern]) => pattern.test(plain))?.[1] ?? null
  );
}

export function normalizeTime(value: unknown): string | null {
  const time = asText(value)?.trim() ?? '';
  return TIME.test(time) ? time : null;
}

export function normalizeDurationMinutes(value: unknown): number | null {
  const number =
    typeof value === 'string' && /^\d+$/.test(value.trim())
      ? Number(value)
      : value;
  return typeof number === 'number' &&
    Number.isInteger(number) &&
    number >= 5 &&
    number <= 480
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

export function normalizeSlot(
  name: SlotName,
  value: unknown,
  today: string,
  intent?: ActionIntent,
): SlotValue {
  switch (name) {
    case 'documentNumber':
      return normalizeDocumentNumber(value);
    case 'date':
      // Ver la agenda de un día pasado es válido; una cita nueva no.
      return ['agenda.show', 'agenda.summary', 'appointment.find'].includes(intent ?? '')
        ? normalizeAgendaDate(value, today)
        : normalizeFutureDate(value, today);
    case 'birthDate':
      return normalizePastDate(value, today);
    case 'targetDate':
      return normalizeFutureDate(value, today);
    case 'targetTime':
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
    case 'toothNumber': {
      const tooth = asText(value)?.trim() ?? '';
      return FDI_TOOTH_PATTERN.test(tooth) ? tooth : null;
    }
    case 'treatmentName':
      return normalizeFreeText(value, 120);
    case 'serviceName':
      return normalizeFreeText(value, 150);
    case 'price':
      return value === 0 ? 0 : normalizeAmountMinor(value);
    case 'quoteNumber':
      return typeof value === 'number' &&
        Number.isSafeInteger(value) &&
        value > 0
        ? value
        : null;
    case 'items': {
      if (!Array.isArray(value) || !value.length || value.length > 30)
        return null;
      const items: RequestedItem[] = [];
      for (const row of value) {
        if (
          !isRecord(row) ||
          typeof row.name !== 'string' ||
          row.name.length > 150
        )
          return null;
        const name = normalizeFreeText(row.name, 150);
        const quantity = row.quantity;
        if (
          !name ||
          typeof quantity !== 'number' ||
          !Number.isInteger(quantity) ||
          quantity < 1 ||
          quantity > 9999
        )
          return null;
        items.push({ name, quantity });
      }
      return items;
    }
    case 'amount':
      return normalizeAmountMinor(value);
    case 'method':
      return normalizePaymentMethod(value);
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
    slots[responseSlotName(name)] = normalizeSlot(
      name,
      rawSlots[name],
      today,
      intent,
    );
  }
  if ((intent.startsWith('agenda.') && intent !== 'agenda.show') ||
      (intent.startsWith('appointment.') && intent !== 'appointment.create')) {
    for (const key of COMMAND_CATALOG[intent].slots) {
      if (rawSlots[key] != null && slots[responseSlotName(key)] == null) {
        return { intent: 'unknown', slots: {} };
      }
    }
  }
  if (intent.startsWith('odontogram.') && rawSlots.toothNumber != null && !slots.toothNumber) {
    return { intent: 'unknown', slots: {} };
  }
  if (intent === 'treatment.create' && rawSlots.amount != null && slots.amountMinor === null) {
    return { intent: 'unknown', slots: {} };
  }
  // Nunca convertir una lista inválida en una cotización parcial.
  if (
    intent === 'quotation.prepare' &&
    rawSlots.items != null &&
    !slots.items
  ) {
    return { intent: 'unknown', slots: {} };
  }
  return { intent, slots };
}

export const UNKNOWN_COMMAND_SUMMARY =
  'No entendí una acción disponible. Prueba, por ejemplo: "Crear cita para Ana mañana a las 10".';

const PAYMENT_METHOD_LABELS: Readonly<Record<PaymentMethod, string>> = {
  CASH: 'efectivo',
  TRANSFER: 'transferencia',
  QR: 'QR',
  CARD: 'tarjeta',
};

/** 20000 → "Bs 200,00"; 150000050 → "Bs 1.500.000,50" (formato es-BO). */
export function formatBolivianos(amountMinor: number): string {
  const whole = Math.trunc(amountMinor / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const cents = String(amountMinor % 100).padStart(2, '0');
  return `Bs ${whole},${cents}`;
}

/** Resumen corto en español construido por código, nunca por el modelo. */
export function summarizeCommand(command: InterpretedCommand): string {
  if (command.intent === 'unknown') return UNKNOWN_COMMAND_SUMMARY;
  const slots = command.slots;
  const text = (name: ResponseSlotName) => {
    const value = slots[name];
    return value === null || value === undefined ? null : String(value);
  };
  const fullName =
    [text('firstName'), text('lastName')].filter(Boolean).join(' ') || null;
  const date = text('date');
  const birthDate = text('birthDate');
  const duration = text('durationMinutes');
  const practitioner = text('practitionerName');
  const document = text('documentNumber');
  const amountMinor = slots.amountMinor;
  const method = text('method') as PaymentMethod | null;
  // En la cita el odontólogo es quien atiende; en la agenda, de quién es.
  const practitionerLabel =
    practitioner &&
    (command.intent === 'agenda.show' ? practitioner : `con ${practitioner}`);
  const parts = [
    COMMAND_CATALOG[command.intent].label,
    text('patientName') ?? fullName,
    text('serviceName'),
    text('treatmentName'),
    text('toothNumber') && `Pieza ${text('toothNumber')}`,
    text('quoteNumber') && `COT-${text('quoteNumber')}`,
    document && `CI ${document}`,
    date && shortDateLabel(date),
    text('time'),
    text('targetDate') && `para ${text('targetDate')}`,
    text('targetTime'),
    duration && `${duration} min`,
    practitionerLabel,
    text('reason'),
    text('phone') && `tel. ${text('phone')}`,
    text('email'),
    birthDate && `nac. ${shortDateLabel(birthDate, true)}`,
    typeof amountMinor === 'number' && formatBolivianos(amountMinor),
    method && PAYMENT_METHOD_LABELS[method],
  ].filter((part): part is string => Boolean(part));
  return `Entendí: ${parts.join(' · ')}`;
}
