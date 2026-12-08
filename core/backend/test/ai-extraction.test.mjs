import test from 'node:test';
import assert from 'node:assert/strict';
import { Module, UnauthorizedException, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import {
  INTERNAL_SERVICE_SECRET_HEADER,
  InternalServiceGuard,
  internalServiceSecret,
} from '../dist/common/http/internal-service.guard.js';
import { productionConfigErrors } from '../dist/config/production-requirements.js';
import { AiError } from '../dist/modules/ai/application/ai-error.js';
import { AI_FEATURES, findAiFeature } from '../dist/modules/ai/application/ai-feature-registry.js';
import { outputSchemaViolation } from '../dist/modules/ai/application/output-schema.js';
import { AiExtractionSettings } from '../dist/modules/ai/application/ports/ai-extraction-settings.js';
import { AiRateLimiter } from '../dist/modules/ai/application/ports/ai-rate-limiter.js';
import { TextExtractionProvider } from '../dist/modules/ai/application/ports/text-extraction.provider.js';
import { ExtractStructuredDataUseCase } from '../dist/modules/ai/application/use-case/extract-structured-data.use-case.js';
import {
  aiConfig,
  DEFAULT_AI_EXTRACT_FALLBACK_MODELS,
  DEFAULT_AI_EXTRACT_MODEL,
  DEFAULT_AI_TIMEOUT_MS,
} from '../dist/modules/ai/infrastructure/ai.config.js';
import {
  HF_CHAT_COMPLETIONS_URL,
  HuggingFaceExtractionProvider,
} from '../dist/modules/ai/infrastructure/hugging-face-extraction.provider.js';
import { InMemoryAiRateLimiter } from '../dist/modules/ai/infrastructure/in-memory-ai-rate-limiter.js';
import { toAiHttpException } from '../dist/modules/ai/presentation/http/ai-http-error.js';
import { InternalAiController } from '../dist/modules/ai/presentation/http/internal-ai.controller.js';

// HAG-146: IA genérica de Core para servicios internos. Nunca llama a Hugging Face real.

const SECRET = 'secreto-interno-de-pruebas-0123456789abcdef';
const FAKE_TOKEN = 'hf_token_de_pruebas_no_real';
const ORG_ID = '00000000-0000-4000-8000-0000000000a1';
const MEMBERSHIP_ID = '00000000-0000-4000-8000-0000000000b1';
const FEATURE = 'dentistry.command-palette';
const SECRET_TEXT = 'Paciente Juana Pérez, DNI 12345678, dolor en molar';
const SCHEMA = {
  type: 'object',
  properties: {
    intent: { type: 'string', enum: ['create_patient', 'search_patient', 'unknown'] },
    query: { type: ['string', 'null'] },
    count: { type: 'integer' },
  },
  required: ['intent', 'query'],
  additionalProperties: false,
};

function withEnv(t, values) {
  const previous = {};
  for (const [name, value] of Object.entries(values)) {
    previous[name] = process.env[name];
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  t.after(() => {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
}

function contextWith(headers) {
  return { switchToHttp: () => ({ getRequest: () => ({ headers }) }) };
}

function assertInternalAuthRequired(fn) {
  assert.throws(fn, (error) => {
    assert.ok(error instanceof UnauthorizedException);
    assert.equal(error.getResponse().code, 'INTERNAL_AUTH_REQUIRED');
    return true;
  });
}

test('InternalServiceGuard exige el secreto exacto en x-internal-service-secret', (t) => {
  withEnv(t, { CORE_INTERNAL_SERVICE_SECRET: SECRET });
  const guard = new InternalServiceGuard();
  assert.equal(guard.canActivate(contextWith({ [INTERNAL_SERVICE_SECRET_HEADER]: SECRET })), true);
  for (const headers of [
    {},
    { [INTERNAL_SERVICE_SECRET_HEADER]: '' },
    { [INTERNAL_SERVICE_SECRET_HEADER]: 'otro' },
    { [INTERNAL_SERVICE_SECRET_HEADER]: `${SECRET}x` },
    { [INTERNAL_SERVICE_SECRET_HEADER]: SECRET.slice(0, -1) },
    { 'x-bff-secret': SECRET },
  ]) {
    assertInternalAuthRequired(() => guard.canActivate(contextWith(headers)));
  }
});

test('InternalServiceGuard rechaza todo si el secreto falta o es corto', (t) => {
  const guard = new InternalServiceGuard();
  withEnv(t, { CORE_INTERNAL_SERVICE_SECRET: undefined });
  assertInternalAuthRequired(() => guard.canActivate(contextWith({ [INTERNAL_SERVICE_SECRET_HEADER]: SECRET })));
  process.env.CORE_INTERNAL_SERVICE_SECRET = 'corto';
  assertInternalAuthRequired(() => guard.canActivate(contextWith({ [INTERNAL_SERVICE_SECRET_HEADER]: 'corto' })));
  assert.equal(internalServiceSecret({ CORE_INTERNAL_SERVICE_SECRET: `  ${SECRET} ` }), SECRET);
  assert.equal(internalServiceSecret({ CORE_INTERNAL_SERVICE_SECRET: 'x'.repeat(31) }), null);
});

test('producción: con HF_TOKEN exige CORE_INTERNAL_SERVICE_SECRET >= 32; sin HF_TOKEN no', () => {
  const base = {
    NODE_ENV: 'production',
    BFF_SHARED_SECRET: 'secreto-bff-de-pruebas-0123456789abcdef',
    DATABASE_URL: 'postgresql://u:p@h/app?sslmode=require',
  };
  assert.deepEqual(productionConfigErrors(base), []);
  assert.deepEqual(productionConfigErrors({ ...base, HF_TOKEN: FAKE_TOKEN, CORE_INTERNAL_SERVICE_SECRET: SECRET }), []);
  for (const CORE_INTERNAL_SERVICE_SECRET of [undefined, '', 'corto']) {
    const errors = productionConfigErrors({ ...base, HF_TOKEN: FAKE_TOKEN, CORE_INTERNAL_SERVICE_SECRET });
    assert.equal(errors.length, 1);
    assert.match(errors[0], /CORE_INTERNAL_SERVICE_SECRET es obligatorio con HF_TOKEN/);
    assert.doesNotMatch(errors[0], new RegExp(FAKE_TOKEN));
  }
  assert.deepEqual(productionConfigErrors({ NODE_ENV: 'development', HF_TOKEN: FAKE_TOKEN }), []);
});

test('aiConfig: IA opcional, modelo fijado a proveedor y timeout acotado', () => {
  assert.deepEqual(aiConfig({}), {
    token: null,
    model: DEFAULT_AI_EXTRACT_MODEL,
    fallbackModels: ['openai/gpt-oss-20b:parasail'],
    timeoutMs: DEFAULT_AI_TIMEOUT_MS,
  });
  assert.deepEqual(DEFAULT_AI_EXTRACT_FALLBACK_MODELS, ['openai/gpt-oss-20b:parasail']);
  assert.equal(DEFAULT_AI_EXTRACT_MODEL, 'openai/gpt-oss-20b:deepinfra');
  assert.equal(DEFAULT_AI_TIMEOUT_MS, 8000);
  assert.deepEqual(aiConfig({ HF_TOKEN: ` ${FAKE_TOKEN} `, AI_EXTRACT_MODEL: 'org/model:groq', AI_TIMEOUT_MS: '5000' }), {
    token: FAKE_TOKEN,
    model: 'org/model:groq',
    fallbackModels: ['openai/gpt-oss-20b:parasail'],
    timeoutMs: 5000,
  });
  assert.throws(() => aiConfig({ AI_EXTRACT_MODEL: 'openai/gpt-oss-20b' }), /AI_EXTRACT_MODEL/);
  for (const AI_TIMEOUT_MS of ['0', '-1', 'abc', '60001', '1.5']) {
    assert.throws(() => aiConfig({ AI_TIMEOUT_MS }), /AI_TIMEOUT_MS/, AI_TIMEOUT_MS);
  }
});

test('registro de funcionalidades: claves propias con sus límites', () => {
  assert.deepEqual(findAiFeature(FEATURE), {
    maxInputChars: 300,
    maxOutputTokens: 1000,
    reasoningEffort: 'low',
    perMembershipPerMinute: 20,
    perOrganizationPerMinute: 120,
  });
  for (const key of ['dentistry.otra', '', 'constructor', '__proto__', 'toString']) {
    assert.equal(findAiFeature(key), null, key);
  }
  assert.ok(Object.isFrozen(AI_FEATURES));
  assert.ok(Object.isFrozen(AI_FEATURES[FEATURE]));
});

test('limitador en memoria: ventana fija, Retry-After y sin consumir al rechazar', () => {
  const limiter = new InMemoryAiRateLimiter();
  const windows = (member) => [
    { key: `m:${member}`, limit: 2, windowMs: 60_000 },
    { key: 'org', limit: 3, windowMs: 60_000 },
  ];
  assert.deepEqual(limiter.consume(windows('a'), 0), { allowed: true });
  assert.deepEqual(limiter.consume(windows('a'), 1000), { allowed: true });
  // El miembro "a" agota su cupo; el rechazo no gasta el de la organización.
  assert.deepEqual(limiter.consume(windows('a'), 2000), { allowed: false, retryAfterSeconds: 58 });
  assert.deepEqual(limiter.consume(windows('a'), 3000), { allowed: false, retryAfterSeconds: 57 });
  assert.deepEqual(limiter.consume(windows('b'), 4000), { allowed: true });
  assert.deepEqual(limiter.consume(windows('c'), 5000), { allowed: false, retryAfterSeconds: 55 });
  // Nueva ventana.
  assert.deepEqual(limiter.consume(windows('a'), 60_000), { allowed: true });
  assert.deepEqual(limiter.consume(windows('a'), 60_000), { allowed: true });
  assert.equal(limiter.consume(windows('a'), 60_000).allowed, false);
});

test('validación de la salida contra el esquema (primer nivel)', () => {
  assert.equal(outputSchemaViolation({ intent: 'unknown', query: null }, SCHEMA), null);
  assert.equal(outputSchemaViolation({ intent: 'search_patient', query: 'juan', count: 2 }, SCHEMA), null);
  for (const value of [null, [], 'texto', 3]) {
    assert.match(outputSchemaViolation(value, SCHEMA), /no es un objeto/);
  }
  assert.match(outputSchemaViolation({ intent: 'unknown' }, SCHEMA), /requerida "query"/);
  assert.match(outputSchemaViolation({ intent: 'borrar_todo', query: null }, SCHEMA), /enum en "intent"/);
  assert.match(outputSchemaViolation({ intent: 'unknown', query: 4 }, SCHEMA), /tipo inválido en "query"/);
  assert.match(outputSchemaViolation({ intent: 'unknown', query: null, count: 1.5 }, SCHEMA), /tipo inválido en "count"/);
  assert.match(outputSchemaViolation({ intent: 'unknown', query: null, extra: 1 }, SCHEMA), /no permitida "extra"/);
  assert.equal(outputSchemaViolation({ a: 1 }, { type: 'object' }), null);
});

function fakeProvider(behaviour) {
  const calls = [];
  return {
    calls,
    provider: Object.assign(Object.create(TextExtractionProvider.prototype), {
      async extract(request) {
        calls.push(request);
        return behaviour(request);
      },
    }),
  };
}

function useCase({ behaviour = async () => ({ json: { intent: 'unknown', query: null }, usage: { inputTokens: 50, outputTokens: 12 } }), enabled = true } = {}) {
  const { provider, calls } = fakeProvider(behaviour);
  const settings = { enabled, model: DEFAULT_AI_EXTRACT_MODEL };
  const instance = new ExtractStructuredDataUseCase(settings, provider, new InMemoryAiRateLimiter());
  const logs = [];
  instance.logger = {
    log: (entry) => logs.push({ level: 'log', entry }),
    warn: (entry) => logs.push({ level: 'warn', entry }),
  };
  return { instance, calls, logs };
}

const input = (overrides = {}) => ({
  featureKey: FEATURE,
  organizationId: ORG_ID,
  membershipId: MEMBERSHIP_ID,
  instructions: 'Extrae la intención.',
  text: SECRET_TEXT,
  schemaName: 'command',
  jsonSchema: SCHEMA,
  ...overrides,
});

async function assertAiError(promise, code) {
  await assert.rejects(promise, (error) => {
    assert.ok(error instanceof AiError, String(error));
    assert.equal(error.code, code);
    assert.ok(!error.message.includes(SECRET_TEXT));
    return true;
  });
}

function assertLogsWithoutContent(logs) {
  const serialized = JSON.stringify(logs);
  assert.ok(!serialized.includes(SECRET_TEXT));
  assert.ok(!serialized.includes('Extrae la intención'));
  assert.ok(!serialized.includes(FAKE_TOKEN));
}

test('caso de uso: éxito con el modelo, límites de la funcionalidad y log sin contenido', async () => {
  const { instance, calls, logs } = useCase();
  const result = await instance.execute(input());
  assert.deepEqual(result, {
    result: { intent: 'unknown', query: null },
    usage: { inputTokens: 50, outputTokens: 12 },
    model: DEFAULT_AI_EXTRACT_MODEL,
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].model, DEFAULT_AI_EXTRACT_MODEL);
  assert.equal(calls[0].maxOutputTokens, 1000);
  assert.equal(calls[0].reasoningEffort, 'low');
  assert.equal(calls[0].schemaName, 'command');
  assert.equal(calls[0].text, SECRET_TEXT);
  assert.equal(logs.length, 1);
  assert.equal(logs[0].level, 'log');
  assert.deepEqual(
    { ...logs[0].entry, latencyMs: 0 },
    {
      event: 'ai.extract',
      outcome: 'ok',
      featureKey: FEATURE,
      organizationId: ORG_ID,
      membershipId: MEMBERSHIP_ID,
      model: DEFAULT_AI_EXTRACT_MODEL,
      inputTokens: 50,
      outputTokens: 12,
      latencyMs: 0,
    },
  );
  assertLogsWithoutContent(logs);
});

test('caso de uso: validaciones previas sin llamar al proveedor', async () => {
  const { instance, calls, logs } = useCase();
  await assertAiError(instance.execute(input({ featureKey: 'dentistry.otra' })), 'AI_FEATURE_UNKNOWN');
  await assertAiError(instance.execute(input({ text: 'x'.repeat(301) })), 'AI_INPUT_TOO_LONG');
  await assertAiError(
    instance.execute(input({ jsonSchema: { type: 'object', description: 'x'.repeat(16_001) } })),
    'AI_INPUT_TOO_LONG',
  );
  assert.equal((await instance.execute(input({ text: 'x'.repeat(300) }))).model, DEFAULT_AI_EXTRACT_MODEL);
  assert.equal(calls.length, 1);
  assert.deepEqual(
    logs.map((log) => log.entry.outcome),
    ['AI_FEATURE_UNKNOWN', 'AI_INPUT_TOO_LONG', 'AI_INPUT_TOO_LONG', 'ok'],
  );

  const disabled = useCase({ enabled: false });
  await assertAiError(disabled.instance.execute(input()), 'AI_DISABLED');
  assert.equal(disabled.calls.length, 0);
});

test('caso de uso: salida que no cumple el esquema → AI_INVALID_OUTPUT con tokens en el log', async () => {
  for (const json of [{ intent: 'borrar_todo', query: null }, ['no', 'objeto'], 'texto', null]) {
    const { instance, logs } = useCase({ behaviour: async () => ({ json, usage: { inputTokens: 9, outputTokens: 3 } }) });
    await assertAiError(instance.execute(input()), 'AI_INVALID_OUTPUT');
    assert.equal(logs[0].level, 'warn');
    assert.equal(logs[0].entry.outcome, 'AI_INVALID_OUTPUT');
    assert.equal(logs[0].entry.outputTokens, 3);
    assertLogsWithoutContent(logs);
  }
});

test('caso de uso: errores del proveedor (timeout, error, fallo inesperado)', async () => {
  const timeout = useCase({ behaviour: async () => { throw new AiError('AI_PROVIDER_TIMEOUT'); } });
  await assertAiError(timeout.instance.execute(input()), 'AI_PROVIDER_TIMEOUT');
  assert.equal(timeout.logs[0].entry.outcome, 'AI_PROVIDER_TIMEOUT');

  const failed = useCase({ behaviour: async () => { throw new AiError('AI_PROVIDER_ERROR', undefined, undefined, 503); } });
  // HAG-158: un 5xx o 429 del único proveedor es saturación: 503 con «inténtalo en unos segundos».
  await assertAiError(failed.instance.execute(input()), 'AI_PROVIDER_UNAVAILABLE');
  assert.equal(failed.logs[0].entry.providerStatus, 503);
  assert.equal(failed.logs[0].entry.outcome, 'AI_PROVIDER_UNAVAILABLE');

  // Un fallo no tipado no se filtra tal cual (podría llevar el texto).
  const unexpected = useCase({ behaviour: async () => { throw new Error(`fallo con ${SECRET_TEXT}`); } });
  await assertAiError(unexpected.instance.execute(input()), 'AI_PROVIDER_ERROR');
  assertLogsWithoutContent(unexpected.logs);
});

test('caso de uso: 20 por membresía y 120 por organización por minuto', async () => {
  const { instance, calls } = useCase();
  let now = 0;
  const clock = () => now;
  for (let i = 0; i < 20; i += 1) await instance.execute(input(), clock);
  await assert.rejects(instance.execute(input(), clock), (error) => {
    assert.equal(error.code, 'AI_RATE_LIMITED');
    assert.equal(error.retryAfterSeconds, 60);
    return true;
  });
  assert.equal(calls.length, 20);

  // Otras membresías de la misma organización hasta 120 en total.
  for (let i = 0; i < 100; i += 1) {
    const membershipId = `00000000-0000-4000-8000-${String(i + 1000).padStart(12, '0')}`;
    await instance.execute(input({ membershipId }), clock);
  }
  await assertAiError(
    instance.execute(input({ membershipId: '00000000-0000-4000-8000-00000000ffff' }), clock),
    'AI_RATE_LIMITED',
  );
  // Otra organización no se ve afectada; al minuto siguiente se libera.
  await instance.execute(
    input({ organizationId: '00000000-0000-4000-8000-0000000000a2', membershipId: '00000000-0000-4000-8000-0000000000b2' }),
    clock,
  );
  now = 60_000;
  await instance.execute(input(), clock);
});

test('errores HTTP: estado y código estables, Retry-After en 429', () => {
  const expected = {
    AI_FEATURE_UNKNOWN: 400,
    AI_INPUT_TOO_LONG: 400,
    AI_RATE_LIMITED: 429,
    AI_DISABLED: 503,
    AI_PROVIDER_ERROR: 502,
    AI_PROVIDER_TIMEOUT: 504,
    AI_PROVIDER_UNAVAILABLE: 503,
    AI_INVALID_OUTPUT: 502,
  };
  for (const [code, status] of Object.entries(expected)) {
    const headers = {};
    const exception = toAiHttpException(new AiError(code, undefined, 7), { setHeader: (k, v) => { headers[k] = v; } });
    assert.equal(exception.getStatus(), status, code);
    assert.equal(exception.getResponse().code, code);
    assert.equal(typeof exception.getResponse().message, 'string');
    const retriable = code === 'AI_RATE_LIMITED' || code === 'AI_PROVIDER_UNAVAILABLE';
    assert.deepEqual(headers, retriable ? { 'Retry-After': '7' } : {});
  }
  const other = new Error('otro');
  assert.equal(toAiHttpException(other), other);
});

function stubFetch(respond) {
  const requests = [];
  const fetchImpl = async (url, init) => {
    requests.push({ url, init, body: JSON.parse(init.body) });
    return respond(init);
  };
  return { fetchImpl, requests };
}

const completion = (content, extra = {}) =>
  new Response(
    JSON.stringify({
      choices: [{ message: { role: 'assistant', content }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 120, completion_tokens: 30 },
      ...extra,
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );

const providerRequest = (overrides = {}) => ({
  model: DEFAULT_AI_EXTRACT_MODEL,
  instructions: 'Extrae la intención.',
  text: SECRET_TEXT,
  jsonSchema: SCHEMA,
  schemaName: 'command',
  maxOutputTokens: 400,
  ...overrides,
});

async function assertProviderError(promise, code) {
  await assert.rejects(promise, (error) => {
    assert.ok(error instanceof AiError, String(error));
    assert.equal(error.code, code);
    const serialized = `${error.message} ${error.stack} ${JSON.stringify(error)}`;
    assert.ok(!serialized.includes(SECRET_TEXT));
    assert.ok(!serialized.includes(FAKE_TOKEN));
    return true;
  });
}

test('adaptador HF: forma de la petición (modelo fijado, json_schema estricto, temperature 0)', async () => {
  const { fetchImpl, requests } = stubFetch(() => completion('{"intent":"search_patient","query":"juana"}'));
  const provider = new HuggingFaceExtractionProvider({ token: FAKE_TOKEN, timeoutMs: 1000, fetch: fetchImpl });
  const result = await provider.extract(providerRequest());
  assert.deepEqual(result, {
    json: { intent: 'search_patient', query: 'juana' },
    usage: { inputTokens: 120, outputTokens: 30 },
  });

  assert.equal(requests.length, 1);
  const [{ url, init, body }] = requests;
  assert.equal(url, 'https://router.huggingface.co/v1/chat/completions');
  assert.equal(url, HF_CHAT_COMPLETIONS_URL);
  assert.equal(init.method, 'POST');
  assert.equal(init.headers.Authorization, `Bearer ${FAKE_TOKEN}`);
  assert.equal(init.headers['Content-Type'], 'application/json');
  assert.ok(init.signal instanceof AbortSignal);
  assert.deepEqual(body, {
    model: 'openai/gpt-oss-20b:deepinfra',
    messages: [
      { role: 'system', content: 'Extrae la intención.' },
      { role: 'user', content: SECRET_TEXT },
    ],
    response_format: { type: 'json_schema', json_schema: { name: 'command', schema: SCHEMA, strict: true } },
    max_tokens: 400,
    temperature: 0,
  });
});

test('adaptador HF: envía reasoning_effort solo cuando la funcionalidad lo define', async () => {
  const { fetchImpl, requests } = stubFetch(() => completion('{"intent":"unknown","query":null}'));
  const provider = new HuggingFaceExtractionProvider({ token: FAKE_TOKEN, timeoutMs: 1000, fetch: fetchImpl });
  await provider.extract(providerRequest({ maxOutputTokens: 1000, reasoningEffort: 'low' }));
  assert.equal(requests[0].body.reasoning_effort, 'low');
  assert.equal(requests[0].body.max_tokens, 1000);
});

test('adaptador HF: sin token no llama y responde AI_DISABLED', async () => {
  const { fetchImpl, requests } = stubFetch(() => completion('{}'));
  const provider = new HuggingFaceExtractionProvider({ token: null, timeoutMs: 1000, fetch: fetchImpl });
  await assertProviderError(provider.extract(providerRequest()), 'AI_DISABLED');
  assert.equal(requests.length, 0);
});

test('adaptador HF: timeout → AI_PROVIDER_TIMEOUT', async () => {
  const hanging = async (_url, init) =>
    new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    });
  const provider = new HuggingFaceExtractionProvider({ token: FAKE_TOKEN, timeoutMs: 20, fetch: hanging });
  await assertProviderError(provider.extract(providerRequest()), 'AI_PROVIDER_TIMEOUT');
});

test('adaptador HF: errores del proveedor y salidas inválidas, sin texto ni token', async () => {
  const cases = [
    // El cuerpo de error repite la entrada: no debe aparecer en el error.
    [() => new Response(JSON.stringify({ error: `bad input ${SECRET_TEXT}` }), { status: 400 }), 'AI_PROVIDER_ERROR', 400],
    [() => new Response('fallo', { status: 503 }), 'AI_PROVIDER_ERROR', 503],
    [() => { throw new TypeError(`fetch failed ${FAKE_TOKEN}`); }, 'AI_PROVIDER_ERROR', undefined],
    [() => new Response('no es json', { status: 200 }), 'AI_PROVIDER_ERROR', undefined],
    [() => completion(`no es json: ${SECRET_TEXT}`), 'AI_INVALID_OUTPUT', undefined],
    [() => completion(null), 'AI_INVALID_OUTPUT', undefined],
    [() => new Response(JSON.stringify({ choices: [] }), { status: 200 }), 'AI_INVALID_OUTPUT', undefined],
    [
      () => new Response(JSON.stringify({ choices: [{ message: { content: '{"intent":' }, finish_reason: 'length' }] }), { status: 200 }),
      'AI_INVALID_OUTPUT',
      undefined,
    ],
  ];
  for (const [respond, code, status] of cases) {
    const { fetchImpl } = stubFetch(respond);
    const provider = new HuggingFaceExtractionProvider({ token: FAKE_TOKEN, timeoutMs: 1000, fetch: fetchImpl });
    await assert.rejects(provider.extract(providerRequest()), (error) => {
      assert.equal(error.providerStatus, status);
      return true;
    });
    await assertProviderError(provider.extract(providerRequest()), code);
  }
});

test('adaptador HF: usage ausente cuenta 0 tokens', async () => {
  const { fetchImpl } = stubFetch(() => completion('{"intent":"unknown","query":null}', { usage: undefined }));
  const provider = new HuggingFaceExtractionProvider({ token: FAKE_TOKEN, timeoutMs: 1000, fetch: fetchImpl });
  assert.deepEqual((await provider.extract(providerRequest())).usage, { inputTokens: 0, outputTokens: 0 });
});

async function startApp(t, { behaviour } = {}) {
  withEnv(t, { CORE_INTERNAL_SERVICE_SECRET: SECRET });
  const { provider, calls } = fakeProvider(
    behaviour ?? (async () => ({ json: { intent: 'unknown', query: null }, usage: { inputTokens: 5, outputTokens: 2 } })),
  );
  class TestModule {}
  Module({
    controllers: [InternalAiController],
    providers: [
      ExtractStructuredDataUseCase,
      InternalServiceGuard,
      { provide: AiExtractionSettings, useValue: { enabled: true, model: DEFAULT_AI_EXTRACT_MODEL } },
      { provide: TextExtractionProvider, useValue: provider },
      { provide: AiRateLimiter, useClass: InMemoryAiRateLimiter },
    ],
  })(TestModule);
  const app = await NestFactory.create(TestModule, { logger: false });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  await app.listen(0, '127.0.0.1');
  t.after(() => app.close());
  const base = (await app.getUrl()).replace('[::1]', '127.0.0.1');
  const call = (body, headers = { [INTERNAL_SERVICE_SECRET_HEADER]: SECRET }) =>
    fetch(`${base}/internal/ai/extract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
  return { call, calls };
}

test('POST /internal/ai/extract: secreto de servicio, validación y contrato de respuesta', async (t) => {
  const { call, calls } = await startApp(t);

  const unauthorized = await call(input(), {});
  assert.equal(unauthorized.status, 401);
  assert.equal((await unauthorized.json()).code, 'INTERNAL_AUTH_REQUIRED');
  const wrong = await call(input(), { [INTERNAL_SERVICE_SECRET_HEADER]: 'otro', Authorization: 'Bearer x' });
  assert.equal(wrong.status, 401);
  assert.equal(calls.length, 0);

  const ok = await call(input());
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), {
    result: { intent: 'unknown', query: null },
    usage: { inputTokens: 5, outputTokens: 2 },
    model: DEFAULT_AI_EXTRACT_MODEL,
  });
  // El esquema llega intacto (whitelist no lo recorta).
  assert.deepEqual(calls[0].jsonSchema, SCHEMA);

  for (const body of [
    input({ organizationId: 'no-uuid' }),
    input({ membershipId: undefined }),
    input({ instructions: 'x'.repeat(8001) }),
    input({ text: '' }),
    input({ schemaName: 'con espacios' }),
    input({ jsonSchema: 'texto' }),
    { ...input(), extra: true },
  ]) {
    const response = await call(body);
    assert.equal(response.status, 400, JSON.stringify(Object.keys(body)));
  }

  const unknown = await call(input({ featureKey: 'dentistry.otra' }));
  assert.equal(unknown.status, 400);
  assert.deepEqual(await unknown.json(), {
    statusCode: 400,
    code: 'AI_FEATURE_UNKNOWN',
    message: 'Funcionalidad de IA desconocida.',
  });
  const tooLong = await call(input({ text: 'x'.repeat(301) }));
  assert.equal(tooLong.status, 400);
  assert.equal((await tooLong.json()).code, 'AI_INPUT_TOO_LONG');
});

test('POST /internal/ai/extract: 429 con Retry-After y 504 por timeout', async (t) => {
  const { call } = await startApp(t);
  for (let i = 1; i < 20; i += 1) assert.equal((await call(input())).status, 200);
  assert.equal((await call(input())).status, 200);
  const limited = await call(input());
  assert.equal(limited.status, 429);
  assert.equal((await limited.json()).code, 'AI_RATE_LIMITED');
  assert.ok(Number(limited.headers.get('retry-after')) >= 1);

  const timeout = await startApp(t, { behaviour: async () => { throw new AiError('AI_PROVIDER_TIMEOUT'); } });
  const response = await timeout.call(input());
  assert.equal(response.status, 504);
  const body = await response.json();
  assert.equal(body.code, 'AI_PROVIDER_TIMEOUT');
  assert.ok(!JSON.stringify(body).includes(SECRET_TEXT));
});

// HAG-158: proveedores de respaldo con proveedor fijado.

function fallbackUseCase(outcomes, { totalBudgetMs = 9000, clock } = {}) {
  const queue = [...outcomes];
  const { provider, calls } = fakeProvider(async () => {
    const next = queue.shift();
    if (next instanceof Error) throw next;
    return next;
  });
  const settings = {
    enabled: true,
    model: 'openai/gpt-oss-20b:deepinfra',
    fallbackModels: ['openai/gpt-oss-20b:parasail', 'openai/gpt-oss-20b:otro'],
    totalBudgetMs,
  };
  const instance = new ExtractStructuredDataUseCase(settings, provider, new InMemoryAiRateLimiter());
  const logs = [];
  instance.logger = { log: (entry) => logs.push({ level: 'log', entry }), warn: (entry) => logs.push({ level: 'warn', entry }) };
  return { run: () => instance.execute(input(), clock), calls, logs };
}

const OK = { json: { intent: 'unknown', query: null }, usage: { inputTokens: 40, outputTokens: 9 } };
const busy = (status = 429) => new AiError('AI_PROVIDER_ERROR', undefined, undefined, status);

test('respaldo: 429 del primero → responde el segundo y el log anota el intento fallido', async () => {
  const { run, calls, logs } = fallbackUseCase([busy(429), OK]);
  const result = await run();
  assert.equal(result.model, 'openai/gpt-oss-20b:parasail');
  assert.deepEqual(calls.map((c) => c.model), ['openai/gpt-oss-20b:deepinfra', 'openai/gpt-oss-20b:parasail']);
  assert.equal(calls[1].text, SECRET_TEXT);
  assert.equal(logs.length, 1);
  assert.equal(logs[0].entry.outcome, 'ok');
  assert.equal(logs[0].entry.model, 'openai/gpt-oss-20b:parasail');
  assert.deepEqual(logs[0].entry.failedAttempts, [
    { model: 'openai/gpt-oss-20b:deepinfra', outcome: 'AI_PROVIDER_ERROR', providerStatus: 429 },
  ]);
  assertLogsWithoutContent(logs);
});

test('respaldo: 5xx, error de red y timeout también pasan al siguiente', async () => {
  const { run, calls } = fallbackUseCase([busy(502), new AiError('AI_PROVIDER_TIMEOUT'), OK]);
  assert.equal((await run()).model, 'openai/gpt-oss-20b:otro');
  assert.equal(calls.length, 3);
  const network = fallbackUseCase([new AiError('AI_PROVIDER_ERROR'), OK]);
  assert.equal((await network.run()).model, 'openai/gpt-oss-20b:parasail');
});

test('respaldo: todos saturados → AI_PROVIDER_UNAVAILABLE con Retry-After', async () => {
  const { run, calls, logs } = fallbackUseCase([busy(429), busy(503), busy(429)]);
  await assert.rejects(run(), (error) => {
    assert.equal(error.code, 'AI_PROVIDER_UNAVAILABLE');
    assert.equal(error.retryAfterSeconds, 5);
    return true;
  });
  assert.equal(calls.length, 3);
  assert.equal(logs[0].entry.outcome, 'AI_PROVIDER_UNAVAILABLE');
  assert.equal(logs[0].entry.failedAttempts.length, 3);
});

test('respaldo: solo timeouts → AI_PROVIDER_TIMEOUT (no es saturación)', async () => {
  const timeout = () => new AiError('AI_PROVIDER_TIMEOUT');
  const { run } = fallbackUseCase([timeout(), timeout(), timeout()]);
  await assertAiError(run(), 'AI_PROVIDER_TIMEOUT');
});

test('respaldo: errores definitivos no se reintentan', async () => {
  for (const error of [busy(401), busy(400), new AiError('AI_INVALID_OUTPUT'), new AiError('AI_DISABLED')]) {
    const { run, calls } = fallbackUseCase([error, OK]);
    await assertAiError(run(), error.code);
    assert.equal(calls.length, 1, `${error.code} ${error.providerStatus}`);
  }
  // Una salida que no cumple el esquema tampoco cambia de proveedor.
  const invalid = fallbackUseCase([{ json: { otra: 1 }, usage: { inputTokens: 1, outputTokens: 1 } }, OK]);
  await assertAiError(invalid.run(), 'AI_INVALID_OUTPUT');
  assert.equal(invalid.calls.length, 1);
});

test('respaldo: sin margen de tiempo no prueba el siguiente', async () => {
  let now = 0;
  const clock = () => now;
  const { run, calls } = fallbackUseCase(
    [busy(429), OK],
    { totalBudgetMs: 9000, clock },
  );
  // El primer intento "tarda" 8 s: quedan 1 s < margen mínimo.
  const original = calls.push.bind(calls);
  calls.push = (request) => { now += 8000; return original(request); };
  await assert.rejects(run(), (error) => error.code === 'AI_PROVIDER_UNAVAILABLE');
  assert.equal(calls.length, 1);
});

test('aiConfig: respaldos configurables, fijados, sin duplicados y desactivables', () => {
  assert.deepEqual(aiConfig({ AI_EXTRACT_FALLBACK_MODELS: '' }).fallbackModels, []);
  assert.deepEqual(
    aiConfig({ AI_EXTRACT_FALLBACK_MODELS: ' a/b:x , a/b:y,a/b:x, openai/gpt-oss-20b:deepinfra ' }).fallbackModels,
    ['a/b:x', 'a/b:y'],
  );
  assert.throws(() => aiConfig({ AI_EXTRACT_FALLBACK_MODELS: 'openai/gpt-oss-20b' }), /AI_EXTRACT_FALLBACK_MODELS/);
  assert.throws(() => aiConfig({ AI_EXTRACT_FALLBACK_MODELS: 'a/b:1,a/b:2,a/b:3,a/b:4' }), /AI_EXTRACT_FALLBACK_MODELS/);
});
