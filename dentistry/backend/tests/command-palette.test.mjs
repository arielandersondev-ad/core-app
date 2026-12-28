import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Logger, Module, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { SignJWT } from 'jose';

/**
 * Paleta de comandos (HAG-148): catálogo, esquema, normalización, cliente de
 * Core con fetch simulado y endpoint HTTP con un intérprete falso. Nunca llama
 * a Core ni a un proveedor de IA reales.
 */
const directory = mkdtempSync(join(tmpdir(), 'command-palette-'));
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const keyPath = join(directory, 'public.pem');
writeFileSync(keyPath, publicKey.export({ type: 'spki', format: 'pem' }));
Object.assign(process.env, {
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://isolated:isolated@127.0.0.1:1/never_connect',
  FRONTEND_URL: 'http://127.0.0.1:3000',
  JWT_PUBLIC_KEY_PATH: keyPath,
  JWT_ISSUER: 'command-palette-tests',
  JWT_DENTISTRY_AUDIENCE: 'dentistry-api',
  CORE_INTERNAL_URL: '',
  CORE_INTERNAL_SERVICE_SECRET: '',
});

const { allowedIntents } = await import('../dist/modules/command/domain/command-catalog.js');
const { buildCommandSchema, buildCommandInstructions } = await import(
  '../dist/modules/command/application/command-prompt.js'
);
const { normalizeCommand, summarizeCommand } = await import(
  '../dist/modules/command/application/command-normalization.js'
);
const { CoreAiClient } = await import('../dist/modules/command/infrastructure/core-ai.client.js');
const { CommandInterpreter, CommandInterpreterError } = await import(
  '../dist/modules/command/application/ports/command-interpreter.js'
);
const { parseCoreInternalConfig } = await import('../dist/config/core-internal-env.js');
const { parsePlanEntitlements } = await import(
  '../dist/modules/auth/application/contracts/plan-entitlements.js'
);
const { CommandModule } = await import('../dist/modules/command/command.module.js');
const { DentistryAuthModule } = await import('../dist/modules/auth/dentistry-auth.module.js');
const { PlanEntitlementsReader } = await import(
  '../dist/modules/auth/application/ports/plan-entitlements.reader.js'
);
const { TimeZoneResolver } = await import('../dist/common/infrastructure/time-zone.resolver.js');

const FULL_PLAN = parsePlanEntitlements({
  schemaVersion: 1,
  features: { clinicalHistory: true, appointments: true, payments: true, voiceCommands: true },
});
const ALL_PERMISSIONS = [
  'dentistry:appointments:create',
  'dentistry:patients:create',
  'dentistry:payments:read',
];
const SECRET = 'secreto-interno-de-pruebas-0123456789abcdef';

test('el catálogo solo ofrece acciones con permiso y módulo del plan', () => {
  assert.deepEqual(allowedIntents(ALL_PERMISSIONS, FULL_PLAN), [
    'appointment.create',
    'patient.account',
    'patient.create',
  ]);
  assert.deepEqual(allowedIntents(['dentistry:appointments:create'], FULL_PLAN), ['appointment.create']);
  assert.deepEqual(allowedIntents(['dentistry:treatments:read', 'dentistry:patients:update'], FULL_PLAN), []);
  assert.deepEqual(
    allowedIntents(['dentistry:appointments:read', 'dentistry:patients:read'], FULL_PLAN),
    ['patient.open', 'agenda.show', 'agenda.availability', 'agenda.next', 'agenda.summary', 'appointment.find'],
    'HAG-152: lectura de pacientes y citas habilita la navegación',
  );
  const noPayments = parsePlanEntitlements({ schemaVersion: 1, features: { clinicalHistory: true, appointments: true } });
  assert.deepEqual(allowedIntents(ALL_PERMISSIONS, noPayments), ['appointment.create', 'patient.create']);
  const legacy = parsePlanEntitlements({ schemaVersion: 1 });
  assert.equal(legacy.modules, null);
  assert.equal(allowedIntents(ALL_PERMISSIONS, legacy).length, 3, 'snapshot sin features: todo habilitado');
  assert.deepEqual(allowedIntents(ALL_PERMISSIONS, null), [], 'sin plan vigente no hay acciones');
});

test('el esquema solo contiene las acciones permitidas y sus slots', () => {
  const schema = buildCommandSchema(['appointment.create']);
  assert.deepEqual(schema.required, ['intent', 'slots']);
  assert.equal(schema.additionalProperties, false);
  assert.deepEqual(schema.properties.intent.enum, ['appointment.create', 'unknown']);
  const slots = schema.properties.slots;
  assert.equal(slots.additionalProperties, false);
  assert.deepEqual(Object.keys(slots.properties), [
    'patientName', 'documentNumber', 'date', 'time', 'durationMinutes', 'reason', 'practitionerName',
  ]);
  assert.deepEqual(slots.required, Object.keys(slots.properties));
  assert.deepEqual(slots.properties.durationMinutes.type, ['integer', 'null']);
  assert.deepEqual(slots.properties.date.type, ['string', 'null']);

  const both = buildCommandSchema(['patient.account', 'patient.create']);
  assert.deepEqual(both.properties.intent.enum, ['patient.account', 'patient.create', 'unknown']);
  assert.deepEqual(Object.keys(both.properties.slots.properties), [
    'patientName', 'documentNumber', 'firstName', 'lastName', 'phone', 'email', 'birthDate',
  ]);
});

test('las instrucciones llevan la fecha de la sucursal y solo las acciones permitidas', () => {
  const instructions = buildCommandInstructions(['patient.create'], '2026-12-07', 'America/La_Paz');
  assert.match(instructions, /Hoy es lunes 2026-12-07 \(zona horaria America\/La_Paz\)/);
  assert.match(instructions, /jueves 2026-12-10/);
  assert.match(instructions, /- patient\.create:/);
  assert.doesNotMatch(instructions, /appointment\.create|patient\.account/);
  assert.match(instructions, /"si", "ce i"/);
  assert.match(instructions, /null/);
});

test('normalización determinista de la salida del modelo', () => {
  const today = '2026-12-07';
  const all = ['appointment.create', 'patient.account', 'patient.create'];
  const appointment = (slots) => normalizeCommand({ intent: 'appointment.create', slots }, all, today).slots;
  const patient = (slots) => normalizeCommand({ intent: 'patient.create', slots }, all, today).slots;

  const cases = [
    // [descripción, real, esperado]
    ['CI con espacios', appointment({ documentNumber: '91 67 738' }).documentNumber, '9167738'],
    ['CI con puntos y extensión', appointment({ documentNumber: '9.167.738-lp' }).documentNumber, '9167738LP'],
    ['CI demasiado corta', appointment({ documentNumber: '1234' }).documentNumber, null],
    ['CI sin dígitos', appointment({ documentNumber: 'ABCDEF' }).documentNumber, null],
    ['fecha de hoy', appointment({ date: '2026-12-07' }).date, '2026-12-07'],
    ['fecha futura', appointment({ date: '2026-12-12' }).date, '2026-12-12'],
    ['fecha pasada', appointment({ date: '2026-12-06' }).date, null],
    ['fecha inexistente', appointment({ date: '2027-02-30' }).date, null],
    ['fecha mal formada', appointment({ date: '12/12/2026' }).date, null],
    ['hora válida', appointment({ time: '09:30' }).time, '09:30'],
    ['hora 24', appointment({ time: '24:00' }).time, null],
    ['hora sin cero', appointment({ time: '9:30' }).time, null],
    ['duración válida', appointment({ durationMinutes: 45 }).durationMinutes, 45],
    ['duración como texto', appointment({ durationMinutes: '30' }).durationMinutes, 30],
    ['duración corta', appointment({ durationMinutes: 4 }).durationMinutes, null],
    ['duración larga', appointment({ durationMinutes: 481 }).durationMinutes, null],
    ['duración decimal', appointment({ durationMinutes: 30.5 }).durationMinutes, null],
    ['nombre con espacios', appointment({ patientName: '  Ernesto   Quispe ' }).patientName, 'Ernesto Quispe'],
    ['nombre vacío', appointment({ patientName: '   ' }).patientName, null],
    ['nombre largo', appointment({ patientName: 'a'.repeat(150) }).patientName.length, 100],
    ['motivo largo', appointment({ reason: 'b'.repeat(250) }).reason.length, 200],
    ['teléfono con símbolos', patient({ phone: '+591 700-12345' }).phone, '59170012345'],
    ['teléfono corto', patient({ phone: '12345' }).phone, null],
    ['teléfono largo', patient({ phone: '1234567890123456' }).phone, null],
    ['email válido', patient({ email: ' Ana@Example.COM ' }).email, 'ana@example.com'],
    ['email inválido', patient({ email: 'ana@example' }).email, null],
    ['nacimiento pasado', patient({ birthDate: '1990-05-04' }).birthDate, '1990-05-04'],
    ['nacimiento hoy', patient({ birthDate: '2026-12-07' }).birthDate, '2026-12-07'],
    ['nacimiento futuro', patient({ birthDate: '2026-12-08' }).birthDate, null],
    ['tipo inesperado', appointment({ patientName: { nombre: 'x' } }).patientName, null],
  ];
  for (const [description, actual, expected] of cases) {
    assert.deepEqual(actual, expected, description);
  }

  assert.deepEqual(
    normalizeCommand(
      { intent: 'patient.account', slots: { patientName: 'Ana', date: '2026-12-12', phone: '70012345' } },
      all,
      today,
    ),
    { intent: 'patient.account', slots: { patientName: 'Ana', documentNumber: null } },
    'descarta los slots de otras acciones y completa los propios con null',
  );
  assert.deepEqual(
    normalizeCommand({ intent: 'patient.create', slots: { firstName: 'Ana' } }, ['appointment.create'], today),
    { intent: 'unknown', slots: {} },
    'una acción no permitida se convierte en unknown',
  );
  assert.deepEqual(normalizeCommand({ intent: 'delete.everything' }, all, today), { intent: 'unknown', slots: {} });
  assert.deepEqual(normalizeCommand('texto', all, today), { intent: 'unknown', slots: {} });
  assert.deepEqual(normalizeCommand({ intent: 'unknown', slots: { patientName: 'x' } }, all, today), {
    intent: 'unknown',
    slots: {},
  });
});

test('el resumen lo construye el código', () => {
  const today = '2026-12-07';
  const all = ['appointment.create', 'patient.account', 'patient.create'];
  const summary = (raw) => summarizeCommand(normalizeCommand(raw, all, today));
  assert.equal(
    summary({
      intent: 'appointment.create',
      slots: { patientName: 'Ernesto', documentNumber: '91 67 738', date: '2026-12-12', time: '10:00' },
    }),
    'Entendí: Crear cita · Ernesto · CI 9167738 · sáb 12 dic · 10:00',
  );
  assert.equal(
    summary({ intent: 'patient.create', slots: { firstName: 'Ana', lastName: 'Pérez', birthDate: '1990-05-04' } }),
    'Entendí: Registrar paciente · Ana Pérez · nac. 4 may 1990',
  );
  assert.equal(summary({ intent: 'patient.account', slots: {} }), 'Entendí: Ver cuenta del paciente');
  assert.match(summary({ intent: 'unknown', slots: {} }), /^No entendí/);
});

test('configuración de Core interna: opcional, https y secreto largo en producción', () => {
  assert.equal(parseCoreInternalConfig({}), null);
  assert.equal(parseCoreInternalConfig({ NODE_ENV: 'production' }), null, 'sin URL la función queda deshabilitada');
  assert.equal(parseCoreInternalConfig({ CORE_INTERNAL_URL: 'http://localhost:3002' }), null, 'sin secreto: 503');
  assert.deepEqual(
    parseCoreInternalConfig({ CORE_INTERNAL_URL: 'http://localhost:3002/', CORE_INTERNAL_SERVICE_SECRET: 'dev' }),
    { baseUrl: 'http://localhost:3002', secret: 'dev' },
  );
  assert.throws(() => parseCoreInternalConfig({ CORE_INTERNAL_URL: 'ftp://core' }), /URL http\(s\) válida/);
  assert.throws(
    () => parseCoreInternalConfig({ CORE_INTERNAL_URL: 'https://user:pass@core.example.com' }),
    /sin credenciales/,
  );
  assert.throws(
    () =>
      parseCoreInternalConfig({
        NODE_ENV: 'production',
        CORE_INTERNAL_URL: 'http://core.example.com',
        CORE_INTERNAL_SERVICE_SECRET: SECRET,
      }),
    /debe usar https/,
  );
  for (const secret of [undefined, '', 'corto']) {
    assert.throws(
      () =>
        parseCoreInternalConfig({
          NODE_ENV: 'production',
          CORE_INTERNAL_URL: 'https://core.example.com',
          CORE_INTERNAL_SERVICE_SECRET: secret,
        }),
      /al menos 32/,
    );
  }
  assert.deepEqual(
    parseCoreInternalConfig({
      NODE_ENV: 'production',
      CORE_INTERNAL_URL: 'https://core.example.com/api',
      CORE_INTERNAL_SERVICE_SECRET: SECRET,
    }),
    { baseUrl: 'https://core.example.com/api', secret: SECRET },
  );
});

test('el arranque en producción valida CORE_INTERNAL_URL', () => {
  const load = (extra) => {
    const env = {
      PATH: process.env.PATH,
      DOTENV_CONFIG_PATH: '/dev/null',
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://user:pass@127.0.0.1:1/app?sslmode=require',
      FRONTEND_URL: 'http://127.0.0.1:3000',
      JWT_PUBLIC_KEY_PATH: keyPath,
      JWT_ISSUER: 'command-palette-tests',
      JWT_DENTISTRY_AUDIENCE: 'dentistry-api',
      CORE_INTERNAL_URL: '',
      CORE_INTERNAL_SERVICE_SECRET: '',
      ...extra,
    };
    for (const key of ['PROVIDER', 'ENDPOINT', 'REGION', 'BUCKET', 'ACCESS_KEY_ID', 'SECRET_ACCESS_KEY', 'FORCE_PATH_STYLE']) {
      env[`STORAGE_${key}`] = '';
    }
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', "await import('./dist/config/env.js')"], {
      cwd: new URL('..', import.meta.url),
      env,
      encoding: 'utf8',
    });
    return { ok: result.status === 0, stderr: result.stderr };
  };
  assert.ok(load({}).ok, 'sin URL arranca (la paleta responde 503)');
  assert.ok(load({ CORE_INTERNAL_URL: 'https://core.example.com', CORE_INTERNAL_SERVICE_SECRET: SECRET }).ok);
  const insecure = load({ CORE_INTERNAL_URL: 'http://core.example.com', CORE_INTERNAL_SERVICE_SECRET: SECRET });
  assert.equal(insecure.ok, false);
  assert.match(insecure.stderr, /debe usar https/);
  const weak = load({ CORE_INTERNAL_URL: 'https://core.example.com', CORE_INTERNAL_SERVICE_SECRET: 'corto' });
  assert.equal(weak.ok, false);
  assert.doesNotMatch(weak.stderr, /corto/, 'el error no muestra el secreto');
});

test('cliente de Core: contrato de petición y mapeo de errores', async (t) => {
  Logger.overrideLogger(false);
  t.after(() => Logger.overrideLogger(['log', 'error', 'warn', 'debug', 'verbose', 'fatal']));
  const config = { baseUrl: 'https://core.example.com', secret: SECRET };
  const request = {
    organizationId: randomUUID(),
    membershipId: randomUUID(),
    instructions: 'instrucciones',
    text: 'Crea una cita para Ernesto',
    jsonSchema: { type: 'object' },
  };
  const reply = (status, body) => async () =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const reason = async (client) => {
    try {
      await client.interpret(request);
    } catch (error) {
      assert.ok(error instanceof CommandInterpreterError);
      return error.reason;
    }
    assert.fail('debía fallar');
  };

  const sent = [];
  const ok = new CoreAiClient(config, async (url, init) => {
    sent.push({ url, init });
    return new Response(
      JSON.stringify({ result: { intent: 'unknown', slots: {} }, usage: { inputTokens: 1, outputTokens: 1 }, model: 'm' }),
      { status: 200 },
    );
  });
  assert.deepEqual(await ok.interpret(request), { intent: 'unknown', slots: {} });
  assert.equal(sent[0].url, 'https://core.example.com/internal/ai/extract');
  assert.equal(sent[0].init.method, 'POST');
  assert.equal(sent[0].init.headers['x-internal-service-secret'], SECRET);
  assert.deepEqual(JSON.parse(sent[0].init.body), {
    featureKey: 'dentistry.command-palette',
    organizationId: request.organizationId,
    membershipId: request.membershipId,
    instructions: 'instrucciones',
    text: 'Crea una cita para Ernesto',
    schemaName: 'dentistry_command',
    jsonSchema: { type: 'object' },
  });
  assert.ok(sent[0].init.signal instanceof AbortSignal);

  assert.equal(await reason(new CoreAiClient(null, async () => assert.fail('no debe llamar'))), 'unavailable');
  assert.equal(await reason(new CoreAiClient(config, reply(429, { code: 'AI_RATE_LIMITED' }))), 'rate_limited');
  assert.equal(await reason(new CoreAiClient(config, reply(503, { code: 'AI_DISABLED' }))), 'unavailable');
  // HAG-158: proveedores saturados es temporal y se distingue de IA no configurada.
  assert.equal(await reason(new CoreAiClient(config, reply(503, { code: 'AI_PROVIDER_UNAVAILABLE' }))), 'busy');
  for (const [status, code] of [
    [400, 'AI_FEATURE_UNKNOWN'],
    [400, 'AI_INPUT_TOO_LONG'],
    [401, 'INTERNAL_AUTH_REQUIRED'],
    [502, 'AI_PROVIDER_ERROR'],
    [502, 'AI_INVALID_OUTPUT'],
    [504, 'AI_PROVIDER_TIMEOUT'],
    [500, 'X'],
  ]) {
    assert.equal(await reason(new CoreAiClient(config, reply(status, { code }))), 'failed', code);
  }
  assert.equal(await reason(new CoreAiClient(config, reply(200, { usage: {} }))), 'failed', 'sin result');
  assert.equal(
    await reason(new CoreAiClient(config, async () => new Response('<html>', { status: 200 }))),
    'failed',
    'cuerpo no JSON',
  );
  assert.equal(
    await reason(new CoreAiClient(config, async () => { throw new TypeError('fetch failed'); })),
    'failed',
    'error de red',
  );
  const hanging = (_url, init) =>
    new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason)));
  assert.equal(await reason(new CoreAiClient(config, hanging, 20)), 'failed', 'timeout');
});

test('POST /commands/interpret por HTTP', { timeout: 60_000 }, async (t) => {
  let app;
  t.after(async () => {
    try {
      await app?.close();
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
  const branchId = randomUUID();
  const principal = {
    sub: randomUUID(),
    organizationId: randomUUID(),
    membershipId: randomUUID(),
    branchIds: [branchId],
    permissions: ['dentistry:appointments:create'],
  };
  let currentPlan = FULL_PLAN;
  const zoneCalls = [];
  const timeZones = {
    async forBranch(organizationId, id) {
      zoneCalls.push({ organizationId, branchId: id });
      return 'America/La_Paz';
    },
    async forOrganization(organizationId) {
      zoneCalls.push({ organizationId });
      return 'America/La_Paz';
    },
  };
  const interpreted = [];
  let nextReply = () => ({ intent: 'unknown', slots: {} });
  const interpreter = {
    async interpret(request) {
      interpreted.push(request);
      return nextReply(request);
    },
  };
  class CommandHttpTestModule {}
  Module({
    imports: [DentistryAuthModule],
    controllers: Reflect.getMetadata('controllers', CommandModule),
    providers: [
      ...Reflect.getMetadata('providers', CommandModule).map((provider) =>
        provider.provide === CommandInterpreter ? { provide: CommandInterpreter, useValue: interpreter } : provider,
      ),
      { provide: PlanEntitlementsReader, useValue: { read: async () => currentPlan } },
      { provide: TimeZoneResolver, useValue: timeZones },
    ],
  })(CommandHttpTestModule);
  app = await NestFactory.create(CommandHttpTestModule, { logger: false });
  const { DentistrySessionReader } = await import('../dist/modules/auth/infrastructure/dentistry-session.reader.js');
  app.get(DentistrySessionReader).isActive = async () => true;
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  await app.listen(0, '127.0.0.1');
  const baseUrl = await app.getUrl();
  const token = (overrides = {}) => {
    const now = Math.floor(Date.now() / 1000);
    return new SignJWT({ sid: randomUUID(), ...principal, ...overrides })
      .setProtectedHeader({ alg: 'RS256', typ: 'at+jwt', kid: 'command-palette-test' })
      .setIssuer(process.env.JWT_ISSUER)
      .setAudience('dentistry-api')
      .setIssuedAt(now - 120)
      .setExpirationTime(now + 300)
      .setJti(randomUUID())
      .sign(privateKey);
  };
  const post = async (body, accessToken) => {
    const response = await fetch(`${baseUrl}/commands/interpret`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      body: JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
  const todayLaPaz = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/La_Paz', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date());
  const shift = (days) => new Date(Date.parse(todayLaPaz) + days * 86_400_000).toISOString().slice(0, 10);

  await t.test('exige token', async () => {
    assert.equal((await post({ text: 'hola' })).status, 401);
  });

  await t.test('400 con texto vacío, no textual o de más de 300 caracteres', async () => {
    const accessToken = await token();
    for (const body of [{}, { text: '' }, { text: '    ' }, { text: 42 }, { text: 'x'.repeat(301) }]) {
      assert.equal((await post(body, accessToken)).status, 400, JSON.stringify(body).slice(0, 40));
    }
    assert.equal(
      (await post({ text: `  ${'x'.repeat(300)}  ` }, accessToken)).status,
      200,
      'se recorta antes de medir',
    );
    interpreted.length = 0;
  });

  await t.test('403 COMMANDS_NOT_ALLOWED sin llamar a Core', async () => {
    const noPermission = await post({ text: 'crea una cita' }, await token({ permissions: ['dentistry:treatments:read'] }));
    assert.equal(noPermission.status, 403);
    assert.equal(noPermission.body.code, 'COMMANDS_NOT_ALLOWED');
    currentPlan = parsePlanEntitlements({ schemaVersion: 1, features: { clinicalHistory: true, voiceCommands: true } });
    const outOfPlan = await post({ text: 'crea una cita' }, await token());
    assert.equal(outOfPlan.status, 403);
    assert.equal(outOfPlan.body.code, 'COMMANDS_NOT_ALLOWED');
    currentPlan = null;
    assert.equal((await post({ text: 'crea una cita' }, await token())).status, 403);
    currentPlan = FULL_PLAN;
    assert.equal(interpreted.length, 0);
  });

  await t.test('HAG-155: sin la función voiceCommands responde 403 MODULE_NOT_IN_PLAN sin llamar a Core', async () => {
    for (const plan of [
      parsePlanEntitlements({ schemaVersion: 1, features: { clinicalHistory: true, appointments: true, payments: true } }),
      parsePlanEntitlements({ schemaVersion: 1, features: { appointments: true, voiceCommands: false } }),
      parsePlanEntitlements({ schemaVersion: 1 }),
    ]) {
      currentPlan = plan;
      const response = await post({ text: 'crea una cita' }, await token());
      assert.equal(response.status, 403);
      assert.equal(response.body.code, 'MODULE_NOT_IN_PLAN');
      assert.equal(response.body.module, 'commands');
    }
    currentPlan = FULL_PLAN;
    assert.equal(interpreted.length, 0, 'Core no se consulta');
    nextReply = () => ({ intent: 'unknown', slots: {} });
    const allowed = await post({ text: 'crea una cita' }, await token());
    assert.equal(allowed.status, 200, 'con la función habilitada sí interpreta');
    assert.equal(interpreted.length, 1);
    interpreted.length = 0;
  });

  await t.test('interpreta, normaliza y resume con la fecha de la sucursal activa', async () => {
    const text = 'Crea una cita para Ernesto con el número de si 91 67 738 para el 12 de diciembre de este año';
    nextReply = () => ({
      intent: 'appointment.create',
      slots: {
        patientName: ' Ernesto ',
        documentNumber: '91 67 738',
        date: shift(5),
        time: null,
        durationMinutes: null,
        reason: null,
        practitionerName: null,
      },
    });
    const result = await post({ text: `  ${text} ` }, await token());
    assert.equal(result.status, 200);
    assert.equal(result.body.intent, 'appointment.create');
    assert.deepEqual(result.body.slots, {
      patientName: 'Ernesto',
      documentNumber: '9167738',
      date: shift(5),
      time: null,
      durationMinutes: null,
      reason: null,
      practitionerName: null,
    });
    assert.match(result.body.summary, /^Entendí: Crear cita · Ernesto · CI 9167738 · \S+ \d+ \S+$/);

    const request = interpreted.at(-1);
    assert.equal(request.text, text, 'texto recortado, solo como mensaje del usuario');
    assert.ok(!request.instructions.includes('Ernesto'), 'el texto no entra en las instrucciones');
    assert.match(request.instructions, new RegExp(`Hoy es \\S+ ${todayLaPaz} \\(zona horaria America/La_Paz\\)`));
    assert.equal(request.organizationId, principal.organizationId);
    assert.equal(request.membershipId, principal.membershipId);
    assert.deepEqual(request.jsonSchema.properties.intent.enum, ['appointment.create', 'unknown']);
    assert.deepEqual(zoneCalls.at(-1), { organizationId: principal.organizationId, branchId });
  });

  await t.test('sin sucursal usa la zona de la organización; fechas pasadas → null', async () => {
    nextReply = () => ({ intent: 'appointment.create', slots: { patientName: 'Ana', date: shift(-1) } });
    const result = await post({ text: 'cita para Ana ayer' }, await token({ branchIds: [] }));
    assert.equal(result.status, 200);
    assert.equal(result.body.slots.date, null);
    assert.deepEqual(zoneCalls.at(-1), { organizationId: principal.organizationId });
  });

  await t.test('una acción que el usuario no tiene se devuelve como unknown', async () => {
    nextReply = () => ({ intent: 'patient.create', slots: { firstName: 'Ana' } });
    // "agenda" pasa el filtro previo de appointment.create; el modelo elige otra acción.
    const result = await post({ text: 'agenda a Ana como paciente nueva' }, await token());
    assert.equal(result.status, 200);
    assert.deepEqual({ intent: result.body.intent, slots: result.body.slots }, { intent: 'unknown', slots: {} });
    assert.match(result.body.summary, /^No entendí/);
  });

  await t.test('errores de Core: 429, 503 y 502 con códigos propios', async () => {
    const accessToken = await token();
    for (const [failure, status, code] of [
      ['rate_limited', 429, 'COMMAND_RATE_LIMITED'],
      ['unavailable', 503, 'COMMANDS_UNAVAILABLE'],
      ['busy', 503, 'COMMANDS_BUSY'],
      ['failed', 502, 'COMMAND_INTERPRETATION_FAILED'],
    ]) {
      nextReply = () => {
        throw new CommandInterpreterError(failure);
      };
      const result = await post({ text: 'crea una cita' }, accessToken);
      assert.equal(result.status, status);
      assert.equal(result.body.code, code);
      assert.ok(!JSON.stringify(result.body).includes('crea una cita'));
    }
    nextReply = () => {
      throw new Error('inesperado');
    };
    const unexpected = await post({ text: 'crea una cita' }, accessToken);
    assert.equal(unexpected.status, 502);
    assert.equal(unexpected.body.code, 'COMMAND_INTERPRETATION_FAILED');
  });

  await t.test('sin configuración de Core responde 503 sin salir a la red', async () => {
    const client = new CoreAiClient(null, async () => assert.fail('no debe llamar'));
    await assert.rejects(client.interpret({}), (error) => error.reason === 'unavailable');
  });
});
