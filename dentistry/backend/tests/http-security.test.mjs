import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Controller, Get, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

// HAG-124: límite global por IP de cliente (reenviada por el BFF con su secreto).
// HAG-125: cabeceras de seguridad de la API.

const BFF_SECRET = 'secreto-bff-de-pruebas-0123456789abcdef';

const { resolveClientIp, BFF_SECRET_HEADER, CLIENT_IP_HEADER } = await import(
  '../dist/common/http/client-ip.js'
);
const { httpSecurityConfig } = await import('../dist/common/http/http-security.config.js');
const { configureHttpSecurity } = await import('../dist/common/http/configure-http-security.js');
const { RateLimitModule } = await import('../dist/common/http/rate-limit/rate-limit.module.js');

const fromClient = (ip, secret = BFF_SECRET) => ({ [BFF_SECRET_HEADER]: secret, [CLIENT_IP_HEADER]: ip });

async function startApp(t, env) {
  const previous = {};
  for (const name of ['BFF_SHARED_SECRET', 'RATE_LIMIT_GLOBAL_LIMIT', 'RATE_LIMIT_GLOBAL_TTL_SECONDS', 'TRUST_PROXY']) {
    previous[name] = process.env[name];
    if (env[name] === undefined) delete process.env[name];
    else process.env[name] = env[name];
  }
  class PingController {
    ping() {
      return { ok: true };
    }
  }
  Get()(PingController.prototype, 'ping', Object.getOwnPropertyDescriptor(PingController.prototype, 'ping'));
  Controller('ping')(PingController);
  class TestModule {}
  Module({ imports: [RateLimitModule], controllers: [PingController] })(TestModule);
  const app = await NestFactory.create(TestModule, { logger: false });
  configureHttpSecurity(app);
  app.enableCors({ origin: ['http://127.0.0.1:3000'] });
  await app.listen(0, '127.0.0.1');
  t.after(async () => {
    await app.close();
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  const base = await app.getUrl();
  return (headers = {}) => fetch(`${base}/ping`, { headers });
}

test('la IP del cliente solo se acepta con el secreto del BFF', () => {
  const env = { BFF_SHARED_SECRET: BFF_SECRET };
  const request = (headers) => ({ headers, ip: '10.0.0.1' });
  assert.equal(resolveClientIp(request(fromClient('203.0.113.7')), env), '203.0.113.7');
  assert.equal(resolveClientIp(request(fromClient('203.0.113.7', 'otro')), env), '10.0.0.1');
  assert.equal(resolveClientIp(request({ [CLIENT_IP_HEADER]: '203.0.113.7' }), env), '10.0.0.1');
  assert.equal(resolveClientIp(request(fromClient('203.0.113.7')), {}), '10.0.0.1');
  assert.equal(resolveClientIp(request(fromClient('basura')), env), '10.0.0.1');
  assert.throws(() => httpSecurityConfig({ BFF_SHARED_SECRET: 'corto' }), /BFF_SHARED_SECRET/);
  assert.deepEqual(httpSecurityConfig({}).globalRateLimit, { limit: 600, ttlMs: 60_000 });
});

test('límite global por cliente con 429 estable, Retry-After y cabeceras de helmet', { timeout: 30_000 }, async (t) => {
  const ping = await startApp(t, {
    BFF_SHARED_SECRET: BFF_SECRET,
    RATE_LIMIT_GLOBAL_LIMIT: '3',
    RATE_LIMIT_GLOBAL_TTL_SECONDS: '60',
  });
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const response = await ping({ ...fromClient('198.51.100.1'), Origin: 'http://127.0.0.1:3000' });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('x-powered-by'), null);
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.match(response.headers.get('strict-transport-security') ?? '', /max-age=\d+/);
    // CORS se mantiene para los orígenes configurados.
    assert.equal(response.headers.get('access-control-allow-origin'), 'http://127.0.0.1:3000');
  }
  const blocked = await ping(fromClient('198.51.100.1'));
  assert.equal(blocked.status, 429);
  assert.deepEqual(await blocked.json(), {
    statusCode: 429,
    code: 'TOO_MANY_REQUESTS',
    message: 'Demasiados intentos. Espera un momento e inténtalo de nuevo.',
  });
  assert.ok(Number(blocked.headers.get('retry-after')) > 0);
  // Otro usuario detrás del mismo BFF no queda bloqueado.
  assert.equal((await ping(fromClient('198.51.100.2'))).status, 200);
  // Con un secreto falso la cabecera se ignora: cuenta la IP del socket.
  assert.equal((await ping(fromClient('198.51.100.3', 'falso'))).status, 200);
});

test('sin secreto configurado, rotar x-client-ip no esquiva el límite global', { timeout: 30_000 }, async (t) => {
  const ping = await startApp(t, { RATE_LIMIT_GLOBAL_LIMIT: '2' });
  assert.equal((await ping(fromClient('198.51.100.10'))).status, 200);
  assert.equal((await ping(fromClient('198.51.100.11'))).status, 200);
  assert.equal((await ping(fromClient('198.51.100.12'))).status, 429);
});
