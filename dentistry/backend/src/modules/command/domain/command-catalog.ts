import {
  isModuleEnabled,
  type DentistryModule,
  type PlanEntitlements,
} from '../../auth/application/contracts/plan-entitlements.js';

/**
 * Catálogo de la paleta de comandos (HAG-148): qué acciones puede pedir el
 * usuario, qué datos (slots) admite cada una y qué permiso y módulo del plan
 * hacen falta para ofrecerla. Ninguna acción guarda nada: el frontend solo
 * abre la pantalla correspondiente con los datos precargados.
 */

export const COMMAND_INTENTS = ['appointment.create', 'patient.account', 'patient.create'] as const;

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
] as const;

export type SlotName = (typeof SLOT_NAMES)[number];

export type SlotDefinition = {
  type: 'string' | 'integer';
  /** Descripción para el modelo (va en el JSON Schema). */
  description: string;
};

export const SLOT_DEFINITIONS: Readonly<Record<SlotName, SlotDefinition>> = {
  patientName: { type: 'string', description: 'Nombre y/o apellido del paciente tal como se dijo.' },
  documentNumber: { type: 'string', description: 'Número de cédula de identidad (CI) tal como se dijo.' },
  date: { type: 'string', description: 'Fecha de la cita, YYYY-MM-DD.' },
  time: { type: 'string', description: 'Hora de la cita, HH:mm en 24 horas.' },
  durationMinutes: { type: 'integer', description: 'Duración de la cita en minutos.' },
  reason: { type: 'string', description: 'Motivo de la cita.' },
  practitionerName: { type: 'string', description: 'Nombre del odontólogo que atenderá.' },
  firstName: { type: 'string', description: 'Nombre(s) del nuevo paciente.' },
  lastName: { type: 'string', description: 'Apellido(s) del nuevo paciente.' },
  phone: { type: 'string', description: 'Teléfono del nuevo paciente.' },
  email: { type: 'string', description: 'Correo electrónico del nuevo paciente.' },
  birthDate: { type: 'string', description: 'Fecha de nacimiento del nuevo paciente, YYYY-MM-DD.' },
};

export type CommandDefinition = {
  /** Etiqueta corta en español para el resumen ("Entendí: Crear cita · …"). */
  label: string;
  /** Descripción para las instrucciones del modelo. */
  description: string;
  slots: readonly SlotName[];
  permission: string;
  module: DentistryModule;
};

export const COMMAND_CATALOG: Readonly<Record<ActionIntent, CommandDefinition>> = {
  'appointment.create': {
    label: 'Crear cita',
    description: 'Agendar o crear una cita para un paciente.',
    slots: ['patientName', 'documentNumber', 'date', 'time', 'durationMinutes', 'reason', 'practitionerName'],
    permission: 'dentistry:appointments:create',
    module: 'appointments',
  },
  'patient.account': {
    label: 'Ver cuenta del paciente',
    description: 'Ver la cuenta, saldo, deuda o pagos de un paciente.',
    slots: ['patientName', 'documentNumber'],
    // Mismos requisitos que los endpoints de cuenta y pagos (payment.controller.ts).
    permission: 'dentistry:payments:read',
    module: 'payments',
  },
  'patient.create': {
    label: 'Registrar paciente',
    description: 'Registrar o dar de alta un paciente nuevo.',
    slots: ['firstName', 'lastName', 'documentNumber', 'phone', 'email', 'birthDate'],
    permission: 'dentistry:patients:create',
    module: 'patients',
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
