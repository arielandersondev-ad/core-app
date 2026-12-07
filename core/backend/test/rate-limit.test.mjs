import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Module, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

// HAG-124: límites de peticiones e IP del cliente reenviada por el BFF.
// HAG-125: cabeceras de seguridad de la API.

const BFF_SECRET = 'secreto-bff-de-pruebas-0123456789abcdef';
const ADMIN_ORG = '00000000-0000-4000-8000-0000000000a1';
const TARGET_USER = '00000000-0000-4000-8000-0000000000c1';
const REFRESH_SECRET = 'A'.repeat(43);
const sessionToken = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}.${REFRESH_SECRET}`;

// Nunca usar una base o claves reales al importar los providers.
const directory = mkdtempSync(join(tmpdir(), 'core-rate-limit-'));
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
writeFileSync(join(directory, 'private.pem'), privateKey.export({ type: 'pkcs8', format: 'pem' }));
writeFileSync(join(directory, 'public.pem'), publicKey.export({ type: 'spki', format: 'pem' }));
Object.assign(process.env, {
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://isolated:isolated@127.0.0.1:1/never_connect',
  FRONTEND_URL: 'http://127.0.0.1:3000',
  JWT_PRIVATE_KEY_PATH: join(directory, 'private.pem'),
  JWT_PUBLIC_KEY_PATH: join(directory, 'public.pem'),
  JWT_ISSUER: 'rate-limit-tests',
  JWT_CORE_AUDIENCE: 'core-api',
  JWT_KEY_ID: 'rate-limit-tests',
  CORE_ADMIN_ORGANIZATION_ID: ADMIN_ORG,
});
delete process.env.BFF_SHARED_SECRET;
delete process.env.TRUST_PROXY;
delete process.env.RATE_LIMIT_GLOBAL_LIMIT;
delete process.env.RATE_LIMIT_GLOBAL_TTL_SECONDS;
test.after(() => rmSync(directory, { recursive: true, force: true }));

const {
  resolveClientIp,
  normalizeClientIp,
  BFF_SECRET_HEADER,
  CLIENT_IP_HEADER,
} = await import('../dist/common/http/client-ip.js');
const { httpSecurityConfig, trustProxySetting } = await import('../dist/common/http/http-security.config.js');
const { configureHttpSecurity } = await import('../dist/common/http/configure-http-security.js');
const { RateLimitModule } = await import('../dist/common/http/rate-limit/rate-limit.module.js');
const { AUTH_RATE_LIMITS } = await import('../dist/modules/auth/presentation/http/auth-rate-limits.js');
const { AuthController } = await import('../dist/modules/auth/presentation/http/auth.controller.js');
const { UserController } = await import('../dist/modules/user/presentation/http/user.controller.js');
const { LoginUseCase } = await import('../dist/modules/auth/application/use-case/login.use-case.js');
const { RefreshSessionUseCase } = await import('../dist/modules/auth/application/use-case/refresh-session.use-case.js');
const { LogoutUseCase } = await import('../dist/modules/auth/application/use-case/logout.use-case.js');
const { GetCurrentSessionUseCase } = await import('../dist/modules/auth/application/use-case/get-current-session.use-case.js');
const { ChangeOwnPasswordUseCase } = await import('../dist/modules/auth/application/use-case/change-own-password.use-case.js');
const { AccessTokenVerifier } = await import('../dist/modules/auth/application/ports/access-token-verifier.js');
const { AuthSessionRepository } = await import('../dist/modules/auth/application/ports/auth-session.repository.js');
const { CorePermissionService } = await import('../dist/modules/auth/infrastructure/security/core-permission.service.js');
const { CreateUserUseCase } = await import('../dist/modules/user/application/use-case/create-user.use-case.js');
const { ListUsersUseCase } = await import('../dist/modules/user/application/use-case/list-users.use-case.js');
const { ResetUserPasswordUseCase } = await import('../dist/modules/user/application/use-case/reset-user-password.use-case.js');
const { ChangeMembershipStatusUseCase } = await import('../dist/modules/user/application/use-case/change-membership-status.use-case.js');
const { GetUserUseCase } = await import('../dist/modules/user/application/use-case/get-user.use-case.js');
const { ReplaceMembershipBranchesUseCase } = await import('../dist/modules/user/application/use-case/replace-membership-branches.use-case.js');

const tokens = { access_token: 'a', token_type: 'Bearer', expires_in: 900, refresh_token: sessionToken(999), refresh_expires_in: 3600 };

function fakes() {
  const calls = { login: [], reset: [] };
  const providers = [
    { provide: LoginUseCase, useValue: { execute: async (body, audience, client) => { calls.login.push({ body, audience, client }); return tokens; } } },
    { provide: RefreshSessionUseCase, useValue: { execute: async () => tokens } },
    { provide: LogoutUseCase, useValue: { execute: async () => undefined, executeForUser: async () => undefined } },
    { provide: GetCurrentSessionUseCase, useValue: { execute: async () => ({}) } },
    { provide: ChangeOwnPasswordUseCase, useValue: { execute: async () => tokens } },
    // El access token de prueba es el `sub` del actor; su sesión siempre está viva.
    {
      provide: AccessTokenVerifier,
      useValue: { verify: async (token) => ({ sub: token, sessionId: `s-${token}`, organizationId: ADMIN_ORG, membershipId: 'm' }) },
    },
    {
      provide: AuthSessionRepository,
      useValue: { findById: async (id) => ({ id, userId: id.slice(2), revokedAt: null, expiresAt: new Date(Date.now() + 60_000) }) },
    },
    { provide: CorePermissionService, useValue: { hasPermission: async () => true } },
    { provide: CreateUserUseCase, useValue: { execute: async () => ({}) } },
    { provide: ListUsersUseCase, useValue: { execute: async () => ({}) } },
    { provide: ResetUserPasswordUseCase, useValue: { execute: async (input, client) => { calls.reset.push({ input, client }); } } },
    { provide: ChangeMembershipStatusUseCase, useValue: { execute: async () => ({}) } },
    { provide: GetUserUseCase, useValue: { execute: async () => ({}) } },
    { provide: ReplaceMembershipBranchesUseCase, useValue: { execute: async () => ({}) } },
  ];
  return { calls, providers };
}

async function startApp(t, env = {}) {
  const previous = {};
  for (const [name, value] of Object.entries(env)) {
    previous[name] = process.env[name];
    process.env[name] = value;
  }
  const { calls, providers } = fakes();
  class TestModule {}
  Module({ imports: [RateLimitModule], controllers: [AuthController, UserController], providers })(TestModule);
  const app = await NestFactory.create(TestModule, { logger: false });
  configureHttpSecurity(app);
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  await app.listen(0, '127.0.0.1');
  t.after(async () => {
    await app.close();
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  const base = await app.getUrl();
  const call = (path, { body, headers = {}, method = 'POST' } = {}) =>
    fetch(`${base.replace('[::1]', '127.0.0.1')}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  return { call, calls };
}

const fromClient = (ip, secret = BFF_SECRET) => ({ [BFF_SECRET_HEADER]: secret, [CLIENT_IP_HEADER]: ip });

async function assertTooMany(response) {
  assert.equal(response.status, 429);
  assert.deepEqual(await response.json(), {
    statusCode: 429,
    code: 'TOO_MANY_REQUESTS',
    message: 'Demasiados intentos. Espera un momento e inténtalo de nuevo.',
  });
  const retryAfter = Number(response.headers.get('retry-after'));
  assert.ok(Number.isInteger(retryAfter) && retryAfter > 0, `Retry-After inválido: ${retryAfter}`);
}

test('la IP del cliente solo se toma de la cabecera del BFF con el secreto correcto', () => {
  const env = { BFF_SHARED_SECRET: BFF_SECRET };
  const request = (headers, ip = '10.0.0.1') => ({ headers, ip });

  assert.equal(resolveClientIp(request(fromClient('203.0.113.7')), env), '203.0.113.7');
  assert.equal(resolveClientIp(request(fromClient('2001:DB8::1')), env), '2001:db8::1');
  // Secreto incorrecto, ausente o sin configurar en el backend: la IP del socket/proxy.
  assert.equal(resolveClientIp(request(fromClient('203.0.113.7', 'otro')), env), '10.0.0.1');
  assert.equal(resolveClientIp(request(fromClient('203.0.113.7', `${BFF_SECRET}x`)), env), '10.0.0.1');
  assert.equal(resolveClientIp(request({ [CLIENT_IP_HEADER]: '203.0.113.7' }), env), '10.0.0.1');
  assert.equal(resolveClientIp(request(fromClient('203.0.113.7')), {}), '10.0.0.1');
  // Un secreto demasiado corto nunca autoriza la cabecera.
  assert.equal(resolveClientIp(request(fromClient('203.0.113.7', 'corto')), { BFF_SHARED_SECRET: 'corto' }), '10.0.0.1');
  // Con el secreto, una IP inválida en la cabecera se ignora.
  assert.equal(resolveClientIp(request(fromClient('no-es-ip')), env), '10.0.0.1');
  assert.equal(resolveClientIp(request(fromClient('203.0.113.7, 10.0.0.2')), env), '10.0.0.1');
  // IPv4 mapeada en IPv6 y sin IP utilizable.
  assert.equal(resolveClientIp(request({}, '::ffff:192.0.2.4'), env), '192.0.2.4');
  assert.equal(resolveClientIp({ headers: {}, socket: { remoteAddress: '192.0.2.5' } }, env), '192.0.2.5');
  assert.equal(normalizeClientIp(undefined), null);
  assert.equal(normalizeClientIp('999.1.1.1'), null);
});

test('la configuración HTTP valida el secreto, el proxy de confianza y el límite global', () => {
  assert.deepEqual(httpSecurityConfig({}), {
    trustProxy: false,
    bffSecretConfigured: false,
    globalRateLimit: { limit: 600, ttlMs: 60_000 },
  });
  assert.deepEqual(
    httpSecurityConfig({ BFF_SHARED_SECRET: BFF_SECRET, RATE_LIMIT_GLOBAL_LIMIT: '1200', RATE_LIMIT_GLOBAL_TTL_SECONDS: '120' }),
    { trustProxy: false, bffSecretConfigured: true, globalRateLimit: { limit: 1200, ttlMs: 120_000 } },
  );
  assert.throws(() => httpSecurityConfig({ BFF_SHARED_SECRET: 'corto' }), /BFF_SHARED_SECRET/);
  assert.throws(() => httpSecurityConfig({ RATE_LIMIT_GLOBAL_LIMIT: '0' }), /RATE_LIMIT_GLOBAL_LIMIT/);
  assert.throws(() => httpSecurityConfig({ RATE_LIMIT_GLOBAL_TTL_SECONDS: 'abc' }), /RATE_LIMIT_GLOBAL_TTL_SECONDS/);
  assert.equal(trustProxySetting({ TRUST_PROXY: 'true' }), true);
  assert.equal(trustProxySetting({ TRUST_PROXY: 'false' }), false);
  assert.equal(trustProxySetting({ TRUST_PROXY: '1' }), 1);
  assert.equal(trustProxySetting({ TRUST_PROXY: 'loopback, 10.0.0.0/8' }), 'loopback, 10.0.0.0/8');
  assert.throws(() => trustProxySetting({ TRUST_PROXY: '99' }), /TRUST_PROXY/);
  assert.throws(() => trustProxySetting({ TRUST_PROXY: 'a;b' }), /TRUST_PROXY/);
});

test('login: el límite es por correo normalizado y otro correo desde la misma IP no se bloquea', async (t) => {
  const { call } = await startApp(t, { BFF_SHARED_SECRET: BFF_SECRET });
  const { limit } = AUTH_RATE_LIMITS.loginEmail;
  const headers = fromClient('198.51.100.10');
  const login = (email, path = '/auth/dentistry/login') =>
    call(path, { body: { email, password: 'x' }, headers });

  for (let attempt = 0; attempt < limit; attempt += 1) {
    const email = attempt % 2 ? 'ana@example.com' : 'ANA@example.com';
    assert.equal((await login(email, attempt % 3 ? '/auth/dentistry/login' : '/auth/core/login')).status, 201);
  }
  // Mayúsculas y espacios no cambian la clave; tampoco el endpoint de login.
  await assertTooMany(await login('  Ana@Example.COM '));
  await assertTooMany(await call('/auth/core/login', { body: { email: 'ana@example.com', password: 'x' }, headers: fromClient('198.51.100.11') }));
  assert.equal((await login('beto@example.com')).status, 201);
});

test('login: además hay un tope por IP de cliente, independiente del correo', async (t) => {
  const { call } = await startApp(t, { BFF_SHARED_SECRET: BFF_SECRET });
  const { limit } = AUTH_RATE_LIMITS.loginIp;
  const login = (email, ip) => call('/auth/core/login', { body: { email, password: 'x' }, headers: fromClient(ip) });
  for (let attempt = 0; attempt < limit; attempt += 1) {
    assert.equal((await login(`persona${attempt}@example.com`, '198.51.100.20')).status, 201);
  }
  await assertTooMany(await login('otra@example.com', '198.51.100.20'));
  assert.equal((await login('otra@example.com', '198.51.100.21')).status, 201);
});

test('las auditorías de login reciben la IP del cliente solo con el secreto del BFF', async (t) => {
  const { call, calls } = await startApp(t, { BFF_SHARED_SECRET: BFF_SECRET });
  const body = { email: 'audit@example.com', password: 'x' };
  await call('/auth/core/login', { body, headers: { ...fromClient('203.0.113.9'), 'user-agent': 'agente' } });
  await call('/auth/core/login', { body, headers: fromClient('203.0.113.9', 'secreto-falso') });
  await call('/auth/core/login', { body, headers: { [CLIENT_IP_HEADER]: '203.0.113.9' } });
  assert.deepEqual(calls.login[0].client, { ipAddress: '203.0.113.9', userAgent: 'agente' });
  assert.equal(calls.login[1].client.ipAddress, '127.0.0.1');
  assert.equal(calls.login[2].client.ipAddress, '127.0.0.1');
});

test('sin BFF_SHARED_SECRET la cabecera x-client-ip no permite esquivar el límite', async (t) => {
  const { call } = await startApp(t);
  const { limit } = AUTH_RATE_LIMITS.loginIp;
  for (let attempt = 0; attempt < limit; attempt += 1) {
    const response = await call('/auth/core/login', {
      body: { email: `rotando${attempt}@example.com`, password: 'x' },
      headers: fromClient(`198.51.100.${attempt % 250}`),
    });
    assert.equal(response.status, 201);
  }
  await assertTooMany(
    await call('/auth/core/login', { body: { email: 'nueva@example.com', password: 'x' }, headers: fromClient('192.0.2.200') }),
  );
});

test('refresh, cambio de sucursal y cambio de contraseña se limitan por sesión', async (t) => {
  const { call } = await startApp(t, { BFF_SHARED_SECRET: BFF_SECRET });
  const cases = [
    { path: '/auth/dentistry/refresh', rule: AUTH_RATE_LIMITS.refresh, extra: {} },
    { path: '/auth/refresh', rule: AUTH_RATE_LIMITS.refresh, extra: {}, session: 2 },
    { path: '/auth/dentistry/switch-branch', rule: AUTH_RATE_LIMITS.switchBranch, extra: { branchId: TARGET_USER } },
    { path: '/auth/dentistry/password', rule: AUTH_RATE_LIMITS.changePassword, extra: { currentPassword: 'a', newPassword: 'b' } },
  ];
  let ip = 0;
  for (const [index, { path, rule, extra, session }] of cases.entries()) {
    const send = (n) => call(path, {
      body: { refresh_token: sessionToken(n), ...extra },
      headers: fromClient(`198.51.100.${(ip += 1) % 250}`),
    });
    const own = session ?? 100 + index;
    for (let attempt = 0; attempt < rule.limit; attempt += 1) {
      assert.equal((await send(own)).status, 200, `${path} intento ${attempt}`);
    }
    await assertTooMany(await send(own));
    assert.equal((await send(own + 50)).status, 200, `${path}: otra sesión no se bloquea`);
  }
});

test('el restablecimiento de contraseña de Core se limita por actor', async (t) => {
  const { call, calls } = await startApp(t, { BFF_SHARED_SECRET: BFF_SECRET });
  const reset = (actor) => call(`/users/${TARGET_USER}/password-reset`, {
    body: { newPassword: 'Nueva12345' },
    headers: { ...fromClient('198.51.100.30'), Authorization: `Bearer ${actor}` },
  });
  const ACTOR = '00000000-0000-4000-8000-0000000000d1';
  const OTHER = '00000000-0000-4000-8000-0000000000d2';
  for (let attempt = 0; attempt < AUTH_RATE_LIMITS.passwordReset.limit; attempt += 1) {
    assert.equal((await reset(ACTOR)).status, 204);
  }
  await assertTooMany(await reset(ACTOR));
  assert.equal((await reset(OTHER)).status, 204);
  // Sin token no se llega a contar: responde 401 el guard de autenticación.
  assert.equal((await call(`/users/${TARGET_USER}/password-reset`, { body: { newPassword: 'x' } })).status, 401);
  assert.equal(calls.reset.at(-1).client.ipAddress, '198.51.100.30');
});

test('límite global configurable por cliente y cabeceras de seguridad de la API', async (t) => {
  const { call } = await startApp(t, {
    BFF_SHARED_SECRET: BFF_SECRET,
    RATE_LIMIT_GLOBAL_LIMIT: '3',
    RATE_LIMIT_GLOBAL_TTL_SECONDS: '60',
  });
  const logout = (ip) => call('/auth/logout', { body: { refresh_token: sessionToken(1) }, headers: fromClient(ip) });
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const response = await logout('198.51.100.40');
    assert.equal(response.status, 204);
    assert.equal(response.headers.get('x-powered-by'), null);
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.match(response.headers.get('strict-transport-security') ?? '', /max-age=\d+/);
    assert.equal(response.headers.get('x-frame-options'), 'SAMEORIGIN');
  }
  await assertTooMany(await logout('198.51.100.40'));
  assert.equal((await logout('198.51.100.41')).status, 204);
});
