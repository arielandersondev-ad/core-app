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
  'service.find',
  'service.create',
  'service.edit',
  'quotation.prepare',
  'quotation.find',
  'quotation.pdf',
  'quotation.convert',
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
  'serviceName',
  'price',
  'items',
  'quoteNumber',
] as const;

export type SlotName = (typeof SLOT_NAMES)[number];

export type SlotDefinition = {
  type: 'string' | 'integer' | 'number' | 'array';
  /** Descripción para el modelo (va en el JSON Schema). */
  description: string;
};

export const SLOT_DEFINITIONS: Readonly<Record<SlotName, SlotDefinition>> = {
  patientName: {
    type: 'string',
    description: 'Nombre y/o apellido del paciente tal como se dijo.',
  },
  documentNumber: {
    type: 'string',
    description: 'Número de cédula de identidad (CI) tal como se dijo.',
  },
  date: {
    type: 'string',
    description: 'Fecha de la cita o de la agenda, YYYY-MM-DD.',
  },
  time: { type: 'string', description: 'Hora de la cita, HH:mm en 24 horas.' },
  durationMinutes: {
    type: 'integer',
    description: 'Duración de la cita en minutos.',
  },
  reason: { type: 'string', description: 'Motivo de la cita.' },
  practitionerName: { type: 'string', description: 'Nombre del odontólogo.' },
  firstName: { type: 'string', description: 'Nombre(s) del nuevo paciente.' },
  lastName: { type: 'string', description: 'Apellido(s) del nuevo paciente.' },
  phone: { type: 'string', description: 'Teléfono del nuevo paciente.' },
  email: {
    type: 'string',
    description: 'Correo electrónico del nuevo paciente.',
  },
  birthDate: {
    type: 'string',
    description: 'Fecha de nacimiento del nuevo paciente, YYYY-MM-DD.',
  },
  amount: {
    type: 'number',
    description: 'Importe del pago en bolivianos (200.5 = 200,50 Bs).',
  },
  serviceName: { type: 'string', description: 'Nombre o código del servicio.' },
  price: {
    type: 'number',
    description: 'Precio de catálogo explícito en Bs, sin calcular.',
  },
  items: {
    type: 'array',
    description:
      'Servicios solicitados y cantidades, sin importes ni identificadores.',
  },
  quoteNumber: {
    type: 'integer',
    description: 'Número de cotización sin prefijo COT ni ceros iniciales.',
  },
  method: {
    type: 'string',
    description: 'Medio de pago: CASH, TRANSFER, QR o CARD.',
  },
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
  requires?: readonly string[];
  modules?: readonly DentistryModule[];
};

const PATIENT_LOOKUP_SLOTS = ['patientName', 'documentNumber'] as const;

export const COMMAND_CATALOG: Readonly<
  Record<ActionIntent, CommandDefinition>
> = {
  'appointment.create': {
    label: 'Crear cita',
    description: 'Agendar o crear una cita para un paciente.',
    slots: [
      'patientName',
      'documentNumber',
      'date',
      'time',
      'durationMinutes',
      'reason',
      'practitionerName',
    ],
    permission: 'dentistry:appointments:create',
    module: 'appointments',
    triggers: [
      'cita',
      'agend',
      'turno',
      'reserv',
      'consulta',
      'program',
      'separ',
    ],
  },
  'patient.account': {
    label: 'Ver cuenta del paciente',
    description: 'Ver la cuenta, saldo, deuda o pagos de un paciente.',
    slots: ['patientName', 'documentNumber'],
    // Mismos requisitos que los endpoints de cuenta y pagos (payment.controller.ts).
    permission: 'dentistry:payments:read',
    module: 'payments',
    triggers: [
      'cuenta ',
      'cuentas ',
      'saldo',
      'deuda',
      'debe',
      'adeud',
      'pagos',
      'estado de cuenta',
    ],
  },
  'patient.create': {
    label: 'Registrar paciente',
    description: 'Registrar o dar de alta un paciente nuevo.',
    slots: [
      'firstName',
      'lastName',
      'documentNumber',
      'phone',
      'email',
      'birthDate',
    ],
    permission: 'dentistry:patients:create',
    module: 'patients',
    triggers: [
      'paciente',
      'registr',
      'crea',
      'nuev',
      'alta ',
      'anota',
      'inscrib',
      'agrega',
      'anad',
    ],
  },
  'patient.open': {
    label: 'Abrir paciente',
    description: 'Abrir el perfil, la ficha o los datos de un paciente.',
    slots: PATIENT_LOOKUP_SLOTS,
    // GET /patients/:id (patient.controller.ts).
    permission: 'dentistry:patients:read',
    module: 'patients',
    triggers: [
      'perfil',
      'ficha',
      'abr',
      'muestr',
      'mostr',
      'ver ',
      'datos',
      'busca',
      'paciente',
    ],
  },
  'patient.encounters': {
    label: 'Ver historia clínica',
    description:
      'Ver la historia clínica o las atenciones pasadas de un paciente.',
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
    triggers: [
      'antecedente',
      'alergi',
      'alergic',
      'salud',
      'medicacion',
      'medicament',
      'enfermedad',
    ],
  },
  'agenda.show': {
    label: 'Ver agenda',
    description:
      'Ver la agenda de citas de un día, opcionalmente de un odontólogo.',
    slots: ['date', 'practitionerName'],
    // GET /appointments (appointment.controller.ts).
    permission: 'dentistry:appointments:read',
    module: 'appointments',
    triggers: [
      'agenda',
      'calendario',
      'citas',
      'horario',
      'turnos',
      'programacion',
    ],
  },
  'encounter.create': {
    label: 'Nueva atención',
    description:
      'Iniciar una nueva atención (encuentro clínico) para un paciente.',
    slots: PATIENT_LOOKUP_SLOTS,
    // POST /patients/:patientId/clinical-encounters (clinical-encounter.controller.ts).
    permission: 'dentistry:encounters:create',
    module: 'patients',
    triggers: ['atencion', 'atend', 'encuentro', 'consulta', 'evolucion'],
  },
  'service.find': {
    label: 'Buscar servicio',
    description: 'Buscar servicio o consultar su precio.',
    slots: ['serviceName'],
    permission: 'dentistry:services:read',
    module: 'services',
    triggers: [
      'servici',
      'preci',
      'cuest',
      'cost',
      'vale',
      'tarifa',
      'catalog',
      'busca',
    ],
  },
  'service.create': {
    label: 'Nuevo servicio',
    description: 'Registrar un servicio y su precio.',
    slots: ['serviceName', 'price'],
    permission: 'dentistry:services:create',
    module: 'services',
    triggers: ['servici', 'registr', 'agreg', 'crea', 'nuev'],
    requires: ['dentistry:services:read'],
  },
  'service.edit': {
    label: 'Editar servicio',
    description: 'Editar un servicio o su precio.',
    slots: ['serviceName', 'price'],
    permission: 'dentistry:services:update',
    module: 'services',
    triggers: ['servici', 'preci', 'actualiz', 'cambi', 'edit', 'modific'],
    requires: ['dentistry:services:read'],
  },
  'quotation.prepare': {
    label: 'Preparar cotización',
    description: 'Cotizar servicios con o sin paciente.',
    slots: [...PATIENT_LOOKUP_SLOTS, 'items'],
    permission: 'dentistry:quotations:create',
    module: 'services',
    triggers: ['cotiz', 'presupuest', 'proforma'],
    requires: ['dentistry:services:read', 'dentistry:quotations:read'],
  },
  'quotation.find': {
    label: 'Buscar cotizaciones',
    description: 'Historial o búsqueda por paciente o número.',
    slots: ['patientName', 'quoteNumber'],
    permission: 'dentistry:quotations:read',
    module: 'services',
    triggers: ['cotiz', 'presupuest', 'proforma', 'historial'],
    requires: ['dentistry:services:read'],
  },
  'quotation.pdf': {
    label: 'Descargar PDF',
    description: 'PDF de cotización.',
    slots: ['patientName', 'quoteNumber'],
    permission: 'dentistry:quotations:read',
    module: 'services',
    triggers: ['pdf', 'descarg', 'cotiz', 'proforma'],
    requires: ['dentistry:services:read'],
  },
  'quotation.convert': {
    label: 'Convertir cotización',
    description: 'Convertir cotización en tratamiento.',
    slots: ['patientName', 'quoteNumber'],
    permission: 'dentistry:quotations:convert',
    module: 'services',
    triggers: ['convert', 'cotiz', 'tratamiento'],
    requires: [
      'dentistry:services:read',
      'dentistry:quotations:read',
      'dentistry:patients:read',
      'dentistry:treatments:create',
    ],
    modules: ['patients', 'treatments'],
  },
  'payment.register': {
    label: 'Registrar pago',
    description: 'Registrar o cobrar un pago de un paciente.',
    slots: ['patientName', 'documentNumber', 'amount', 'method'],
    // POST .../payment(s) (payment.controller.ts).
    permission: 'dentistry:payments:create',
    module: 'payments',
    triggers: [
      'pago',
      'paga',
      'pague',
      'pagu',
      'cobr',
      'abon',
      'deposit',
      'bolivian',
      'bs ',
      'efectivo',
      'transferencia',
    ],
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
    return (
      permissions.includes(definition.permission) &&
      isModuleEnabled(entitlements, definition.module) &&
      (definition.requires ?? []).every((permission) =>
        permissions.includes(permission),
      ) &&
      (definition.modules ?? []).every((module) =>
        isModuleEnabled(entitlements, module),
      )
    );
  });
}

/** Slots admitidos por las acciones dadas, sin repetir y en el orden de SLOT_NAMES. */
export function slotsFor(intents: readonly ActionIntent[]): SlotName[] {
  const wanted = new Set(
    intents.flatMap((intent) => COMMAND_CATALOG[intent].slots),
  );
  return SLOT_NAMES.filter((slot) => wanted.has(slot));
}
