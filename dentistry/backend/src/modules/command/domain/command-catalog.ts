import {
  isModuleEnabled,
  type DentistryModule,
  type PlanEntitlements,
} from '../../auth/application/contracts/plan-entitlements.js';

/**
 * Catálogo de la paleta de comandos (HAG-148, HAG-152): qué acciones puede
 * pedir el usuario, qué datos (slots) admite cada una, qué permiso y módulo
 * del plan hacen falta para ofrecerla (los mismos que el endpoint que sirve
 * esa pantalla) y qué raíces de palabras la delatan en el filtro previo.
 * Ninguna acción guarda nada: el frontend solo abre la pantalla
 * correspondiente con los datos precargados.
 */

export const COMMAND_INTENTS = [
  'appointment.create',
  'patient.account',
  'patient.create',
  'patient.open',
  'patient.encounters',
  'patient.health-profile',
  'agenda.show',
  'encounter.create',
  'payment.register',
] as const;

export type ActionIntent = (typeof COMMAND_INTENTS)[number];
export type CommandIntent = ActionIntent | 'unknown';

export const SLOT_NAMES = [
  'patientName',
  'documentNumber',
  'date',
  'time',
  'durationMinutes',
  'reason',
  'practitionerName',
  'firstName',
  'lastName',
  'phone',
  'email',
  'birthDate',
  'amount',
  'method',
] as const;

export type SlotName = (typeof SLOT_NAMES)[number];

export type SlotDefinition = {
  type: 'string' | 'integer' | 'number';
  /** Descripción para el modelo (va en el JSON Schema). */
  description: string;
};

export const SLOT_DEFINITIONS: Readonly<Record<SlotName, SlotDefinition>> = {
  patientName: { type: 'string', description: 'Nombre y/o apellido del paciente tal como se dijo.' },
  documentNumber: { type: 'string', description: 'Número de cédula de identidad (CI) tal como se dijo.' },
  date: { type: 'string', description: 'Fecha de la cita o de la agenda, YYYY-MM-DD.' },
  time: { type: 'string', description: 'Hora de la cita, HH:mm en 24 horas.' },
  durationMinutes: { type: 'integer', description: 'Duración de la cita en minutos.' },
  reason: { type: 'string', description: 'Motivo de la cita.' },
  practitionerName: { type: 'string', description: 'Nombre del odontólogo.' },
  firstName: { type: 'string', description: 'Nombre(s) del nuevo paciente.' },
  lastName: { type: 'string', description: 'Apellido(s) del nuevo paciente.' },
  phone: { type: 'string', description: 'Teléfono del nuevo paciente.' },
  email: { type: 'string', description: 'Correo electrónico del nuevo paciente.' },
  birthDate: { type: 'string', description: 'Fecha de nacimiento del nuevo paciente, YYYY-MM-DD.' },
  amount: { type: 'number', description: 'Importe del pago en bolivianos (200.5 = 200,50 Bs).' },
  method: { type: 'string', description: 'Medio de pago: CASH, TRANSFER, QR o CARD.' },
};

export type CommandDefinition = {
  /** Etiqueta corta en español para el resumen ("Entendí: Crear cita · …"). */
  label: string;
  /** Descripción para las instrucciones del modelo. */
  description: string;
  slots: readonly SlotName[];
  permission: string;
  module: DentistryModule;
  /**
   * Raíces de palabras (texto en minúsculas y sin tildes) que delatan la
   * acción en el filtro previo. Coinciden al inicio de una palabra; un espacio
   * final exige que la palabra termine ahí ("ver " no coincide con "verde").
   */
  triggers: readonly string[];
};

const PATIENT_LOOKUP_SLOTS = ['patientName', 'documentNumber'] as const;

export const COMMAND_CATALOG: Readonly<Record<ActionIntent, CommandDefinition>> = {
  'appointment.create': {
    label: 'Crear cita',
    description: 'Agendar o crear una cita para un paciente.',
    slots: ['patientName', 'documentNumber', 'date', 'time', 'durationMinutes', 'reason', 'practitionerName'],
    permission: 'dentistry:appointments:create',
    module: 'appointments',
    triggers: ['cita', 'agend', 'turno', 'reserv', 'consulta', 'program', 'separ'],
  },
  'patient.account': {
    label: 'Ver cuenta del paciente',
    description: 'Ver la cuenta, saldo, deuda o pagos de un paciente.',
    slots: ['patientName', 'documentNumber'],
    // Mismos requisitos que los endpoints de cuenta y pagos (payment.controller.ts).
    permission: 'dentistry:payments:read',
    module: 'payments',
    triggers: ['cuenta ', 'cuentas ', 'saldo', 'deuda', 'debe', 'adeud', 'pagos', 'estado de cuenta'],
  },
  'patient.create': {
    label: 'Registrar paciente',
    description: 'Registrar o dar de alta un paciente nuevo.',
    slots: ['firstName', 'lastName', 'documentNumber', 'phone', 'email', 'birthDate'],
    permission: 'dentistry:patients:create',
    module: 'patients',
    triggers: ['paciente', 'registr', 'crea', 'nuev', 'alta ', 'anota', 'inscrib', 'agrega', 'anad'],
  },
  'patient.open': {
    label: 'Abrir paciente',
    description: 'Abrir el perfil, la ficha o los datos de un paciente.',
    slots: PATIENT_LOOKUP_SLOTS,
    // GET /patients/:id (patient.controller.ts).
    permission: 'dentistry:patients:read',
    module: 'patients',
    triggers: ['perfil', 'ficha', 'abr', 'muestr', 'mostr', 'ver ', 'datos', 'busca', 'paciente'],
  },
  'patient.encounters': {
    label: 'Ver historia clínica',
    description: 'Ver la historia clínica o las atenciones pasadas de un paciente.',
    slots: PATIENT_LOOKUP_SLOTS,
    // GET /patients/:patientId/clinical-encounters (clinical-encounter.controller.ts).
    permission: 'dentistry:encounters:read',
    module: 'patients',
    triggers: ['histori', 'atencion', 'encuentro', 'evolucion', 'expediente'],
  },
  'patient.health-profile': {
    label: 'Ver perfil de salud',
    description: 'Ver antecedentes, alergias o perfil de salud de un paciente.',
    slots: PATIENT_LOOKUP_SLOTS,
    // GET /patients/:patientId/health-profile (patient-health-profile.controller.ts).
    permission: 'dentistry:encounters:read',
    module: 'patients',
    triggers: ['antecedente', 'alergi', 'alergic', 'salud', 'medicacion', 'medicament', 'enfermedad'],
  },
  'agenda.show': {
    label: 'Ver agenda',
    description: 'Ver la agenda de citas de un día, opcionalmente de un odontólogo.',
    slots: ['date', 'practitionerName'],
    // GET /appointments (appointment.controller.ts).
    permission: 'dentistry:appointments:read',
    module: 'appointments',
    triggers: ['agenda', 'calendario', 'citas', 'horario', 'turnos', 'programacion'],
  },
  'encounter.create': {
    label: 'Nueva atención',
    description: 'Iniciar una nueva atención (encuentro clínico) para un paciente.',
    slots: PATIENT_LOOKUP_SLOTS,
    // POST /patients/:patientId/clinical-encounters (clinical-encounter.controller.ts).
    permission: 'dentistry:encounters:create',
    module: 'patients',
    triggers: ['atencion', 'atend', 'encuentro', 'consulta', 'evolucion'],
  },
  'payment.register': {
    label: 'Registrar pago',
    description: 'Registrar o cobrar un pago de un paciente.',
    slots: ['patientName', 'documentNumber', 'amount', 'method'],
    // POST .../payment(s) (payment.controller.ts).
    permission: 'dentistry:payments:create',
    module: 'payments',
    triggers: ['pago', 'paga', 'pague', 'pagu', 'cobr', 'abon', 'deposit', 'bolivian', 'bs ', 'efectivo', 'transferencia'],
  },
};

/**
 * Acciones que el usuario puede pedir: su token trae el permiso y el plan
 * vigente incluye el módulo. Sin plan vigente no hay ninguna.
 */
export function allowedIntents(
  permissions: readonly string[],
  entitlements: PlanEntitlements | null,
): ActionIntent[] {
  if (!entitlements) return [];
  return COMMAND_INTENTS.filter((intent) => {
    const definition = COMMAND_CATALOG[intent];
    return permissions.includes(definition.permission) && isModuleEnabled(entitlements, definition.module);
  });
}

/** Slots admitidos por las acciones dadas, sin repetir y en el orden de SLOT_NAMES. */
export function slotsFor(intents: readonly ActionIntent[]): SlotName[] {
  const wanted = new Set(intents.flatMap((intent) => COMMAND_CATALOG[intent].slots));
  return SLOT_NAMES.filter((slot) => wanted.has(slot));
}
