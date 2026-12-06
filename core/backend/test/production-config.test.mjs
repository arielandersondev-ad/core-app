import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  databaseUrlRequiresTls,
  productionConfigErrors,
} from '../dist/config/production-requirements.js';
import { httpSecurityConfig } from '../dist/common/http/http-security.config.js';

// HAG-132: configuración obligatoria en producción.

const SECRET = 'secreto-bff-de-pruebas-0123456789abcdef';
const TLS_URL = 'postgresql://u:p@ep-x.neon.tech/app?sslmode=require&channel_binding=require';
const PLAIN_URL = 'postgresql://u:p@localhost:5432/app';

test('reconoce las cadenas de conexión que obligan a TLS', () => {
  for (const url of [
    TLS_URL,
    'postgresql://u:p@h/app?sslmode=verify-full',
    'postgresql://u:p@h/app?sslmode=VERIFY-CA',
    'postgres://u:p@h/app?ssl=true',
    'postgres://u:p@h/app?ssl=1',
  ]) {
    assert.equal(databaseUrlRequiresTls(url), true, url);
  }
  for (const url of [
    PLAIN_URL,
    'postgresql://u:p@h/app?sslmode=disable',
    'postgresql://u:p@h/app?sslmode=prefer',
    'postgresql://u:p@h/app?sslmode=no-verify',
    'postgresql://u:p@h/app?ssl=true&sslmode=disable',
    'postgresql://u:p@h/app?ssl=0',
    'no es una url',
  ]) {
    assert.equal(databaseUrlRequiresTls(url), false, url);
  }
});

test('en producción exige BFF_SHARED_SECRET (>= 32) y TLS; fuera de producción nada', () => {
  assert.deepEqual(productionConfigErrors({ NODE_ENV: 'production', BFF_SHARED_SECRET: SECRET, DATABASE_URL: TLS_URL }), []);

  const missing = productionConfigErrors({ NODE_ENV: 'production', DATABASE_URL: PLAIN_URL });
  assert.equal(missing.length, 2);
  assert.match(missing[0], /BFF_SHARED_SECRET es obligatorio en producción/);
  assert.match(missing[1], /DATABASE_URL debe usar TLS/);
  assert.match(
    productionConfigErrors({ NODE_ENV: 'production', BFF_SHARED_SECRET: 'corto', DATABASE_URL: TLS_URL })[0],
    /al menos 32 caracteres/,
  );

  for (const NODE_ENV of [undefined, 'development', 'test']) {
    assert.deepEqual(productionConfigErrors({ NODE_ENV, DATABASE_URL: PLAIN_URL }), []);
  }
});

test('httpSecurityConfig rechaza arrancar en producción sin secreto BFF', () => {
  assert.throws(() => httpSecurityConfig({ NODE_ENV: 'production' }), /BFF_SHARED_SECRET es obligatorio en producción/);
  assert.equal(httpSecurityConfig({ NODE_ENV: 'production', BFF_SHARED_SECRET: SECRET }).bffSecretConfigured, true);
  assert.equal(httpSecurityConfig({ NODE_ENV: 'development' }).bffSecretConfigured, false);
});

test('el servicio no arranca en producción con la configuración incompleta y lo explica', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'core-production-config-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  writeFileSync(join(directory, 'private.pem'), privateKey.export({ type: 'pkcs8', format: 'pem' }));
  writeFileSync(join(directory, 'public.pem'), publicKey.export({ type: 'spki', format: 'pem' }));

  const envModule = fileURLToPath(new URL('../dist/config/env.js', import.meta.url));
  const load = (overrides) => spawnSync(process.execPath, ['--input-type=module', '-e', `await import(${JSON.stringify(envModule)})`], {
    // Directorio vacío: dotenv no encuentra un .env real.
    cwd: directory,
    encoding: 'utf8',
    env: {
      PATH: process.env.PATH,
      FRONTEND_URL: 'http://127.0.0.1:3000',
      JWT_PRIVATE_KEY_PATH: join(directory, 'private.pem'),
      JWT_PUBLIC_KEY_PATH: join(directory, 'public.pem'),
      JWT_ISSUER: 'tests',
      JWT_CORE_AUDIENCE: 'core-api',
      JWT_KEY_ID: 'tests',
      CORE_ADMIN_ORGANIZATION_ID: '00000000-0000-4000-8000-0000000000a1',
      ...overrides,
    },
  });

  const failed = load({ NODE_ENV: 'production', DATABASE_URL: PLAIN_URL });
  assert.notEqual(failed.status, 0);
  assert.match(failed.stderr, /Configuración de producción incompleta/);
  assert.match(failed.stderr, /BFF_SHARED_SECRET es obligatorio/);
  assert.match(failed.stderr, /DATABASE_URL debe usar TLS/);

  assert.equal(load({ NODE_ENV: 'production', DATABASE_URL: TLS_URL, BFF_SHARED_SECRET: SECRET }).status, 0);
  assert.equal(load({ NODE_ENV: 'development', DATABASE_URL: PLAIN_URL }).status, 0);
});
