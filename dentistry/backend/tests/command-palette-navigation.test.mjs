import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';

/**
 * Paleta de comandos (HAG-152): órdenes de navegación y cobro, y filtro previo
 * determinista. Intérprete y lectores falsos: nunca llama a Core ni a un
 * proveedor de IA reales.
 */
Object.assign(process.env, {
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://isolated:isolated@127.0.0.1:1/never_connect',
});

const { allowedIntents, COMMAND_INTENTS } = await import('../dist/modules/command/domain/command-catalog.js');
const { buildCommandSchema, buildCommandInstructions } = await import(
  '../dist/modules/command/application/command-prompt.js'
);
const {
  normalizeCommand,
  summarizeCommand,
  normalizeAmountMinor,
  normalizePaymentMethod,
  formatBolivianos,
  UNKNOWN_COMMAND_SUMMARY,
} = await import('../dist/modules/command/application/command-normalization.js');
const { normalizeCommandText, matchingIntents, passesCommandPrefilter } = await import(
  '../dist/modules/command/application/command-prefilter.js'
);
const { InterpretCommandUseCase } = await import(
  '../dist/modules/command/application/use-case/interpret-command.use-case.js'
);
const { PAYMENT_METHODS } = await import('../dist/modules/payment/domain/entities/payment.entity.js');
const { parsePlanEntitlements } = await import(
  '../dist/modules/auth/application/contracts/plan-entitlements.js'
);

const FULL_PLAN = parsePlanEntitlements({
  schemaVersion: 1,
  features: { clinicalHistory: true, appointments: true, payments: true, services: true, treatments: true, odontogram: true },
});
const ALL_PERMISSIONS = [
  'dentistry:treatments:read', 'dentistry:encounters:update',
  'dentistry:services:read', 'dentistry:services:create', 'dentistry:services:update',
  'dentistry:quotations:read', 'dentistry:quotations:create', 'dentistry:quotations:convert',
  'dentistry:treatments:create',
  'dentistry:appointments:create',
  'dentistry:appointments:read',
  'dentistry:appointments:cancel',
  'dentistry:appointments:manage',
  'dentistry:patients:create',
  'dentistry:patients:read',
  'dentistry:encounters:read',
  'dentistry:encounters:create',
  'dentistry:payments:read',
  'dentistry:payments:create',
];
const TODAY = '2026-12-08'; // martes
const PATIENT_LOOKUP = ['patientName', 'documentNumber'];

test('cada orden nueva exige el permiso y el módulo de su pantalla', () => {
  assert.deepEqual(allowedIntents(ALL_PERMISSIONS, FULL_PLAN), [...COMMAND_INTENTS]);
  const cases = [
    ['patient.open', 'dentistry:patients:read', 'clinicalHistory'],
    ['patient.encounters', 'dentistry:encounters:read', 'clinicalHistory'],
    ['patient.health-profile', 'dentistry:encounters:read', 'clinicalHistory'],
    ['agenda.show', 'dentistry:appointments:read', 'appointments'],
    ['encounter.create', 'dentistry:encounters:create', 'clinicalHistory'],
    ['payment.register', 'dentistry:payments:create', 'payments'],
  ];
  for (const [intent, permission, feature] of cases) {
    assert.ok(allowedIntents([permission], FULL_PLAN).includes(intent), `${intent} con ${permission}`);
    const others = ALL_PERMISSIONS.filter((candidate) => candidate !== permission);
    assert.ok(!allowedIntents(others, FULL_PLAN).includes(intent), `${intent} sin ${permission}`);
    const features = { clinicalHistory: true, appointments: true, payments: true, [feature]: false };
    const plan = parsePlanEntitlements({ schemaVersion: 1, features });
    assert.ok(!allowedIntents(ALL_PERMISSIONS, plan).includes(intent), `${intent} sin ${feature} en el plan`);
  }
  assert.deepEqual(allowedIntents(['dentistry:encounters:read'], FULL_PLAN), [
    'patient.encounters',
    'patient.health-profile',
  ]);
  assert.deepEqual(allowedIntents(['dentistry:payments:create'], FULL_PLAN), ['payment.register']);
});

test('el esquema estricto solo contiene las órdenes permitidas y sus slots', () => {
  const schema = buildCommandSchema(['agenda.show', 'payment.register']);
  assert.deepEqual(schema.properties.intent.enum, ['agenda.show', 'payment.register', 'unknown']);
  const slots = schema.properties.slots;
  assert.equal(slots.additionalProperties, false);
  assert.deepEqual(Object.keys(slots.properties), [
    'patientName', 'documentNumber', 'date', 'practitionerName', 'amount', 'method',
  ]);
  assert.deepEqual(slots.required, Object.keys(slots.properties));
  assert.deepEqual(slots.properties.amount.type, ['number', 'null']);
  assert.deepEqual(slots.properties.method.type, ['string', 'null']);
  for (const property of Object.values(slots.properties)) {
    assert.ok(property.type.includes('null'), 'todo slot es anulable');
  }

  const lookup = buildCommandSchema(['patient.open', 'patient.encounters', 'patient.health-profile', 'encounter.create']);
  assert.deepEqual(Object.keys(lookup.properties.slots.properties), PATIENT_LOOKUP);
  assert.deepEqual(lookup.properties.intent.enum, [
    'patient.open', 'patient.encounters', 'patient.health-profile', 'encounter.create', 'unknown',
  ]);
});

test('las instrucciones solo explican las reglas de las órdenes permitidas', () => {
  const payment = buildCommandInstructions(['payment.register'], TODAY, 'America/La_Paz');
  assert.match(payment, /- payment\.register:/);
  assert.match(payment, /CASH/);
  assert.doesNotMatch(payment, /agenda\.show|encounter\.create/);
  const agenda = buildCommandInstructions(['agenda.show'], TODAY, 'America/La_Paz');
  assert.match(agenda, /agenda\.show admite días pasados/);
  assert.doesNotMatch(agenda, /CASH/);
  const all = buildCommandInstructions([...COMMAND_INTENTS], TODAY, 'America/La_Paz');
  assert.match(all, /encounter\.create.*patient\.encounters/);
  assert.ok(all.length < 4000, `instrucciones acotadas (${all.length} caracteres)`);
});

test('normalización: importes, medio de pago y fecha de agenda', () => {
  const amounts = [
    [200, 20000],
    [200.5, 20050],
    [0.01, 1],
    [19.99, 1999],
    ['200', 20000],
    ['200.50', 20050],
    ['200,5', 20050],
    ['Bs 150', 15000],
    ['1 500 bolivianos', 150000],
    ['1.500', 150000],
    ['10.000.000', null],
    [1_000_000, 100_000_000],
    [1_000_000.01, null],
    [0, null],
    [-5, null],
    [200.555, null],
    ['200.555', 20055500],
    ['doscientos', null],
    [Number.NaN, null],
    [null, null],
    [true, null],
  ];
  for (const [input, expected] of amounts) {
    assert.equal(normalizeAmountMinor(input), expected, `importe ${String(input)}`);
  }

  const methods = [
    ['CASH', 'CASH'],
    ['cash', 'CASH'],
    ['efectivo', 'CASH'],
    ['en efectivo', 'CASH'],
    ['Transferencia', 'TRANSFER'],
    ['depósito bancario', 'TRANSFER'],
    ['QR', 'QR'],
    ['código QR', 'QR'],
    ['tarjeta de débito', 'CARD'],
    ['crédito', 'CARD'],
    ['cheque', null],
    ['', null],
    [null, null],
  ];
  for (const [input, expected] of methods) {
    assert.equal(normalizePaymentMethod(input), expected, `medio ${String(input)}`);
  }
  for (const method of PAYMENT_METHODS) assert.equal(normalizePaymentMethod(method), method);

  const agenda = (date) => normalizeCommand({ intent: 'agenda.show', slots: { date } }, ['agenda.show'], TODAY).slots.date;
  assert.equal(agenda('2026-12-10'), '2026-12-10', 'jueves próximo');
  assert.equal(agenda('2026-12-01'), '2026-12-01', 'agenda pasada');
  assert.equal(agenda('2025-12-08'), '2025-12-08', 'hace un año');
  assert.equal(agenda('2027-12-08'), '2027-12-08', 'dentro de un año');
  assert.equal(agenda('2025-11-30'), null, 'más de un año atrás');
  assert.equal(agenda('2028-01-15'), null, 'más de un año adelante');
  assert.equal(agenda('2027-02-30'), null, 'fecha inexistente');
  assert.equal(agenda('jueves'), null);
  const appointment = normalizeCommand(
    { intent: 'appointment.create', slots: { date: '2026-12-01' } },
    ['appointment.create'],
    TODAY,
  );
  assert.equal(appointment.slots.date, null, 'una cita nueva sigue sin admitir días pasados');
});

test('normalización: forma exacta de los slots por orden', () => {
  const all = [...COMMAND_INTENTS];
  const noisy = {
    patientName: '  Armando  Quispe ',
    documentNumber: '91 67 738',
    date: '2026-12-10',
    practitionerName: ' Dra. López ',
    amount: 200,
    method: 'efectivo',
    phone: '70012345',
    reason: 'x',
  };
  const lookup = { patientName: 'Armando Quispe', documentNumber: '9167738' };
  for (const intent of ['patient.open', 'patient.encounters', 'patient.health-profile', 'encounter.create']) {
    assert.deepEqual(normalizeCommand({ intent, slots: noisy }, all, TODAY), { intent, slots: lookup }, intent);
  }
  assert.deepEqual(normalizeCommand({ intent: 'agenda.show', slots: noisy }, all, TODAY), {
    intent: 'agenda.show',
    slots: { date: '2026-12-10', practitionerName: 'Dra. López' },
  });
  assert.deepEqual(normalizeCommand({ intent: 'payment.register', slots: noisy }, all, TODAY), {
    intent: 'payment.register',
    slots: { ...lookup, amountMinor: 20000, method: 'CASH' },
  });
  assert.deepEqual(normalizeCommand({ intent: 'payment.register', slots: {} }, all, TODAY), {
    intent: 'payment.register',
    slots: { patientName: null, documentNumber: null, amountMinor: null, method: null },
  });
  assert.deepEqual(
    normalizeCommand({ intent: 'payment.register', slots: noisy }, ['patient.account'], TODAY),
    { intent: 'unknown', slots: {} },
    'cobrar sin permiso de crear pagos → unknown',
  );
});

test('el resumen de cada orden nueva lo construye el código', () => {
  const all = [...COMMAND_INTENTS];
  const summary = (intent, slots) => summarizeCommand(normalizeCommand({ intent, slots }, all, TODAY));
  assert.equal(summary('patient.open', { patientName: 'Armando' }), 'Entendí: Abrir paciente · Armando');
  assert.equal(
    summary('patient.encounters', { patientName: 'Armando', documentNumber: '9167738' }),
    'Entendí: Ver historia clínica · Armando · CI 9167738',
  );
  assert.equal(summary('patient.health-profile', { patientName: 'Ana' }), 'Entendí: Ver perfil de salud · Ana');
  assert.equal(
    summary('agenda.show', { date: '2026-12-10', practitionerName: 'Dra. López' }),
    'Entendí: Ver agenda · jue 10 dic · Dra. López',
  );
  assert.equal(summary('agenda.show', {}), 'Entendí: Ver agenda');
  assert.equal(summary('encounter.create', { patientName: 'Armando' }), 'Entendí: Nueva atención · Armando');
  assert.equal(
    summary('payment.register', { patientName: 'Armando', amount: 200, method: 'CASH' }),
    'Entendí: Registrar pago · Armando · Bs 200,00 · efectivo',
  );
  assert.equal(
    summary('payment.register', { patientName: 'Ana', amount: '1500.5', method: 'tarjeta' }),
    'Entendí: Registrar pago · Ana · Bs 1.500,50 · tarjeta',
  );
  assert.equal(formatBolivianos(1), 'Bs 0,01');
  assert.equal(formatBolivianos(100_000_000), 'Bs 1.000.000,00');
});

const SHOULD_PASS = [
  // [texto, una acción que debe coincidir]
  ['Crea una cita para Ernesto con el número de si 91 67 738 para el 12 de diciembre', 'appointment.create'],
  ['agendar a maria lopez el jueves a las 3 de la tarde', 'appointment.create'],
  ['RESERVA UN TURNO PARA JUAN MAÑANA', 'appointment.create'],
  ['programa una consulta para ana perez', 'appointment.create'],
  ['cuanto debe armando quispe', 'patient.account'],
  ['estado de cuenta de la señora rosa', 'patient.account'],
  ['saldo de ernesto si 9167738', 'patient.account'],
  ['Registra un paciente nuevo llamado Pedro Mamani', 'patient.create'],
  ['dar de alta a lucia flores ci 4455667', 'patient.create'],
  ['abre el perfil de armando', 'patient.open'],
  ['ficha de juan perez', 'patient.open'],
  ['muestrame los datos de ana', 'patient.open'],
  ['quiero ver a la paciente rosa choque', 'patient.open'],
  ['historia clinica de armando quispe', 'patient.encounters'],
  ['Atenciones de Ernesto si 91 67 738', 'patient.encounters'],
  ['evolución de la paciente maría', 'patient.encounters'],
  ['antecedentes de juan', 'patient.health-profile'],
  ['¿Es alérgico a la penicilina Pedro?', 'patient.health-profile'],
  ['perfil de salud de ana lopez', 'patient.health-profile'],
  ['medicacion actual de rosa', 'patient.health-profile'],
  ['agenda del jueves', 'agenda.show'],
  ['Agenda de mañana de la doctora López', 'agenda.show'],
  ['que citas hay el lunes', 'agenda.show'],
  ['calendario de la semana pasada', 'agenda.show'],
  ['nueva atención para armando', 'encounter.create'],
  ['nuevo encuentro para ana si 1234567', 'encounter.create'],
  ['atender a juan perez ahora', 'encounter.create'],
  ['registra un pago de 200 bolivianos de armando', 'payment.register'],
  ['cobra 150 a ana en efectivo', 'payment.register'],
  ['Juan abonó cien por QR... págale', 'payment.register'],
  ['deposito de 300 bs de rosa', 'payment.register'],
];

const SHOULD_FILTER = [
  'hola',
  '¿qué hora es?',
  'cómo estás',
  'Gracias',
  'cuéntame un chiste',
  'buenos días',
  '¿quién eres?',
  'qué tiempo hace hoy',
  'ok',
  'jajaja',
];

test('filtro previo: normalización del texto', () => {
  assert.equal(normalizeCommandText('  ¿Abre   la FICHA de Ñandú?  '), 'abre la ficha de nandu');
  assert.equal(normalizeCommandText('Atención, evolución'), 'atencion evolucion');
  assert.equal(normalizeCommandText('C.I. 9.167.738-LP'), 'c i 9 167 738 lp');
});

test('filtro previo: órdenes realistas pasan y la charla se descarta', () => {
  const all = [...COMMAND_INTENTS];
  assert.ok(SHOULD_PASS.length >= 25);
  assert.ok(SHOULD_FILTER.length >= 8);
  for (const [text, intent] of SHOULD_PASS) {
    assert.ok(matchingIntents(text, all).includes(intent), `"${text}" debía delatar ${intent}`);
    assert.ok(passesCommandPrefilter(text, [intent]), `"${text}" con solo ${intent}`);
  }
  for (const text of SHOULD_FILTER) {
    assert.deepEqual(matchingIntents(text, all), [], `"${text}" debía filtrarse`);
  }
});

test('filtro previo: solo cuentan las raíces de las acciones permitidas', () => {
  assert.equal(passesCommandPrefilter('agenda del jueves', ['payment.register']), false);
  assert.equal(passesCommandPrefilter('cobra 150 a ana', ['appointment.create', 'patient.open']), false);
  assert.equal(passesCommandPrefilter('alergias de juan', ['patient.encounters']), false);
  assert.equal(passesCommandPrefilter('alergias de juan', ['patient.health-profile']), true);
  assert.equal(passesCommandPrefilter('', [...COMMAND_INTENTS]), false);
  assert.equal(passesCommandPrefilter('ver ', ['patient.open']), true);
  assert.equal(passesCommandPrefilter('verde', ['patient.open']), false, '"ver " exige fin de palabra');
  assert.equal(passesCommandPrefilter('cuéntame algo', ['patient.account']), false, '"cuenta " no es "cuentame"');
});

test('caso de uso: el filtro previo responde unknown sin llamar a Core ni registrar el texto', async (t) => {
  const logs = [];
  const capture = (message) => logs.push(String(message));
  Logger.overrideLogger({ log: capture, error: capture, warn: capture, debug: capture, verbose: capture, fatal: capture });
  t.after(() => Logger.overrideLogger(['log', 'error', 'warn', 'debug', 'verbose', 'fatal']));
  const calls = [];
  const zones = [];
  const useCase = new InterpretCommandUseCase(
    { read: async () => FULL_PLAN },
    {
      forBranch: async () => (zones.push('branch'), 'America/La_Paz'),
      forOrganization: async () => (zones.push('org'), 'America/La_Paz'),
    },
    {
      interpret: async (request) => {
        calls.push(request);
        return { intent: 'payment.register', slots: { patientName: 'Armando', amount: 200, method: 'efectivo' } };
      },
    },
  );
  const principal = {
    sub: randomUUID(),
    organizationId: randomUUID(),
    membershipId: randomUUID(),
    branchIds: [randomUUID()],
    permissions: ['dentistry:payments:create'],
  };

  const chat = await useCase.execute(principal, 'Hola, ¿cómo estás, secreto-777?');
  assert.deepEqual(chat, { intent: 'unknown', slots: {}, summary: UNKNOWN_COMMAND_SUMMARY });
  assert.equal(calls.length, 0, 'no llama a Core');
  assert.equal(zones.length, 0, 'ni resuelve la zona');
  assert.ok(logs.some((line) => line.includes('command.prefiltered')));
  assert.ok(!logs.some((line) => line.includes('secreto-777')), 'el log no contiene el texto');

  const agendaOnly = await useCase.execute(principal, 'agenda del jueves');
  assert.equal(agendaOnly.intent, 'unknown', 'orden de una acción no permitida: filtrada');
  assert.equal(calls.length, 0);

  const payment = await useCase.execute(principal, 'cobra 200 bolivianos a Armando en efectivo');
  assert.equal(calls.length, 1);
  assert.deepEqual(payment, {
    intent: 'payment.register',
    slots: { patientName: 'Armando', documentNumber: null, amountMinor: 20000, method: 'CASH' },
    summary: 'Entendí: Registrar pago · Armando · Bs 200,00 · efectivo',
  });
  assert.deepEqual(calls[0].jsonSchema.properties.intent.enum, ['payment.register', 'unknown']);
});

test('IA-04 limita servicios y conversión a los permisos y módulos de sus pantallas', () => {
  const read = ['dentistry:services:read', 'dentistry:quotations:read'];
  assert.deepEqual(allowedIntents(read, FULL_PLAN), ['service.find', 'quotation.find', 'quotation.pdf']);
  for (const permission of [...read, 'dentistry:patients:read', 'dentistry:treatments:create', 'dentistry:quotations:convert']) {
    assert.ok(!allowedIntents(ALL_PERMISSIONS.filter(p => p !== permission), FULL_PLAN).includes('quotation.convert'));
  }
  const restricted = parsePlanEntitlements({schemaVersion: 1, features: {services: true}});
  assert.ok(!allowedIntents(ALL_PERMISSIONS, restricted).includes('quotation.convert'));
  assert.ok(allowedIntents(ALL_PERMISSIONS, restricted).includes('quotation.prepare'));
  assert.ok(!allowedIntents(['dentistry:quotations:create'], FULL_PLAN).includes('quotation.prepare'));
  assert.ok(passesCommandPrefilter('¿Cuánto cuesta una limpieza?', ['service.find']));
  assert.ok(passesCommandPrefilter('Cotizar dos limpiezas', ['quotation.prepare']));
});

test('IA-04 valida la lista completa e ignora precios e identificadores inventados', () => {
  const schema = buildCommandSchema(['quotation.prepare']);
  const fields = schema.properties.slots.properties;
  assert.deepEqual(fields.items.items.required, ['name', 'quantity']);
  assert.equal(fields.items.items.additionalProperties, false);
  assert.equal(fields.price, undefined);
  const prepare = items => normalizeCommand({intent:'quotation.prepare', slots:{items, patientName:'María', price:1}}, COMMAND_INTENTS, TODAY);
  const first = {name:' limpieza ',quantity:2, serviceId:'fake', price:1};
  assert.deepEqual(prepare([first, {name:'restauración',quantity:1}]).slots, {
    patientName:'María',documentNumber:null,items:[{name:'limpieza',quantity:2},{name:'restauración',quantity:1}],
  });
  for (const quantity of [-1,0,1.5,10000,'1',null]) {
    assert.equal(prepare([first,{name:'otro',quantity}]).intent,'unknown');
  }
  assert.equal(prepare(Array(31).fill(first)).intent,'unknown');
  assert.equal(prepare(null).intent,'quotation.prepare');
  assert.deepEqual(normalizeCommand({intent:'service.edit',slots:{price:150.75,serviceName:'Resina'}},COMMAND_INTENTS,TODAY).slots,
    {serviceName:'Resina',priceMinor:15075});
});

test('IA-05 la lectura del odontograma no requiere el extra de escritura', () => {
  const readOnly = parsePlanEntitlements({schemaVersion: 1, features: {clinicalHistory: true, treatments: true}});
  const available = allowedIntents(ALL_PERMISSIONS, readOnly);
  for (const intent of ['odontogram.open', 'odontogram.tooth', 'odontogram.history', 'treatment.budget']) {
    assert.ok(available.includes(intent), intent);
  }
  assert.ok(!available.includes('odontogram.finding'));
  assert.ok(!available.includes('treatment.balance'));
  for (const [permission, intent] of [
    ['dentistry:patients:read', 'treatment.list'],
    ['dentistry:encounters:read', 'odontogram.tooth'],
    ['dentistry:encounters:update', 'odontogram.finding'],
    ['dentistry:treatments:create', 'treatment.create'],
    ['dentistry:payments:read', 'treatment.balance'],
  ]) {
    assert.ok(!allowedIntents(ALL_PERMISSIONS.filter(p => p !== permission), FULL_PLAN).includes(intent));
  }
});

test('IA-05 valida dentición permanente y temporal y descarta marcas clínicas del modelo', () => {
  const action = toothNumber => normalizeCommand({
    intent:'odontogram.finding', slots: {patientName:'Ana', toothNumber, surface:'D', finding:'CARIES'},
  }, COMMAND_INTENTS, TODAY);
  for (const tooth of [11, 48, '55', '85']) {
    assert.deepEqual(action(tooth).slots, {patientName:'Ana', documentNumber:null, toothNumber:String(tooth)});
  }
  for (const invalid of ['00','19','56','86','24/25','24.5',{},true]) {
    assert.equal(action(invalid).intent,'unknown');
  }
  assert.ok(passesCommandPrefilter('Registrar caries en la pieza 24 de Ana',['odontogram.finding']));
  assert.ok(passesCommandPrefilter('¿Qué pasos faltan en ortodoncia?',['treatment.pending']));
});

test('IA-05 el presupuesto dictado solo precarga un alta y nunca modifica el saldo', () => {
  const slots = { patientName: 'María', treatmentName: 'Ortodoncia', amount: 3000.25, balance: 7 };
  const create = normalizeCommand({intent:'treatment.create',slots}, COMMAND_INTENTS, TODAY);
  assert.deepEqual(create.slots,{patientName:'María', documentNumber:null, treatmentName:'Ortodoncia', amountMinor:300025});
  assert.equal(normalizeCommand({intent:'treatment.create',slots:{...slots,amount:-1}},COMMAND_INTENTS,TODAY).intent,'unknown');
  assert.deepEqual(normalizeCommand({intent:'treatment.balance',slots},COMMAND_INTENTS,TODAY).slots,
    {patientName:'María',documentNumber:null,treatmentName:'Ortodoncia'});
});

test('IA-06 distingue la cita original del destino y exige permisos de agenda', () => {
  const intent = 'appointment.reschedule';
  const slots = { patientName: 'Ana', date: TODAY, time: '09:30', targetDate: '2026-12-11', targetTime: '15:00' };
  const parse = patch => normalizeCommand({ intent, slots: { ...slots, ...patch } }, [intent], TODAY);
  assert.deepEqual(parse({}).slots, { ...slots, documentNumber: null });
  assert.equal(parse({ targetTime: '25:00' }).intent, 'unknown');
  assert.equal(parse({ targetDate: '2026-12-07' }).intent, 'unknown');
  assert.equal(parse({ date: '2026-02-30' }).intent, 'unknown');
  assert.equal(parse({ date: null }).slots.date, null);
  for (const permission of ['appointments:read', 'patients:read', 'appointments:manage']) {
    assert.ok(!allowedIntents(ALL_PERMISSIONS.filter(p => p !== 'dentistry:' + permission), FULL_PLAN).includes(intent));
  }
  assert.ok(!allowedIntents(ALL_PERMISSIONS.filter(p => p !== 'dentistry:appointments:cancel'), FULL_PLAN).includes('appointment.cancel'));
});
