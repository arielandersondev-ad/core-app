import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// HAG-136: en producción son obligatorios BFF_SHARED_SECRET y TLS hacia la base.

const { httpSecurityConfig } = await import('../dist/common/http/http-security.config.js');
const SECRET = 'secreto-bff-de-pruebas-0123456789abcdef';

test('BFF_SHARED_SECRET es obligatorio solo en producción', () => {
  assert.throws(() => httpSecurityConfig({ NODE_ENV: 'production' }), /BFF_SHARED_SECRET es obligatorio/);
  assert.throws(() => httpSecurityConfig({ NODE_ENV: 'production', BFF_SHARED_SECRET: '  ' }), /obligatorio/);
  assert.throws(() => httpSecurityConfig({ NODE_ENV: 'production', BFF_SHARED_SECRET: 'corto' }), /al menos 32/);
  assert.equal(httpSecurityConfig({ NODE_ENV: 'production', BFF_SHARED_SECRET: SECRET }).bffSecretConfigured, true);
  // Fuera de producción no cambia nada.
  assert.equal(httpSecurityConfig({ NODE_ENV: 'development' }).bffSecretConfigured, false);
  assert.equal(httpSecurityConfig({ NODE_ENV: 'test' }).bffSecretConfigured, false);
  assert.equal(httpSecurityConfig({}).bffSecretConfigured, false);
});

test('DATABASE_URL debe usar TLS en producción', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'production-config-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const keyPath = join(directory, 'public.pem');
  const { publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  writeFileSync(keyPath, publicKey.export({ type: 'spki', format: 'pem' }));

  // La configuración se valida al importar: cada caso en un proceso aislado
  // que nunca conecta (puerto 1) ni lee secretos reales.
  const load = (nodeEnv, databaseUrl) => {
    const env = {
      PATH: process.env.PATH,
      NODE_ENV: nodeEnv,
      DATABASE_URL: databaseUrl,
      FRONTEND_URL: 'http://127.0.0.1:3000',
      JWT_PUBLIC_KEY_PATH: keyPath,
      JWT_ISSUER: 'production-config-tests',
      JWT_DENTISTRY_AUDIENCE: 'dentistry-api',
      // dotenv/config no debe leer el .env local del desarrollador (p. ej. CORE_INTERNAL_URL http).
      DOTENV_CONFIG_PATH: join(directory, 'sin-env.env'),
    };
    for (const key of ['PROVIDER', 'ENDPOINT', 'REGION', 'BUCKET', 'ACCESS_KEY_ID', 'SECRET_ACCESS_KEY', 'FORCE_PATH_STYLE']) {
      env[`STORAGE_${key}`] = '';
    }
    const result = spawnSync(
      process.execPath,
      ['--input-type=module', '-e', "await import('./dist/config/env.js')"],
      { cwd: new URL('..', import.meta.url), env, encoding: 'utf8' },
    );
    return { ok: result.status === 0, stderr: result.stderr };
  };
  const base = 'postgresql://user:pass@127.0.0.1:1/app';

  for (const mode of ['require', 'verify-ca', 'verify-full']) {
    assert.ok(load('production', `${base}?sslmode=${mode}`).ok, mode);
  }
  for (const url of [base, `${base}?sslmode=disable`, `${base}?sslmode=prefer`, `${base}?sslmode=allow`]) {
    const result = load('production', url);
    assert.equal(result.ok, false, url);
    assert.match(result.stderr, /DATABASE_URL debe usar TLS/);
    assert.doesNotMatch(result.stderr, /user:pass/, 'el error no muestra la URL');
  }
  assert.ok(load('development', base).ok, 'sin cambios fuera de producción');
  assert.ok(load('test', base).ok);
});
