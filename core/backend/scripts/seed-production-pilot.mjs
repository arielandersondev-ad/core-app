import { readFileSync, statSync } from 'node:fs';
import { parseArgs, parseEnv } from 'node:util';
import postgres from '@prisma/orm-postgres/runtime';
import contractJson from '@app/db/src/prisma/generated/contract.json' with { type: 'json' };
import { applyPilot, PilotError, previewPilot, readUnoDent } from './production-pilot.mjs';

const { values } = parseArgs({ options: { 'prod-env': { type: 'string' }, apply: { type: 'boolean' } } });

function neonUrl(value, label, readOnly) {
  const url = URL.parse(value ?? '');
  if (url?.protocol !== 'postgresql:' || !url.hostname.endsWith('.neon.tech') || !url.username || !url.password || url.pathname.length <= 1) {
    throw new PilotError(`Configura ${label} con la URL PostgreSQL del proyecto Neon.`);
  }
  url.hostname = url.hostname.replace(/-pooler\./, '.');
  url.searchParams.delete('uselibpqcompat');
  url.searchParams.set('sslmode', 'verify-full');
  url.searchParams.set('options', readOnly
    ? '-c default_transaction_read_only=on -c default_transaction_isolation=serializable -c statement_timeout=30000'
    : '-c statement_timeout=30000');
  return url;
}

async function run() {
  if (!values['prod-env']) throw new PilotError('Indica --prod-env /ruta/al/pilot.env. Por defecto solo se previsualiza.');
  const path = values['prod-env'];
  const envFile = statSync(path, { throwIfNoEntry: false });
  if (!envFile?.isFile() || (envFile.mode & 0o077)) throw new PilotError('El archivo de producción debe existir y tener permisos 600.');
  const env = parseEnv(readFileSync(path, 'utf8'));
  const sourceEnv = parseEnv(readFileSync(new URL('../../../packages/db/.env', import.meta.url), 'utf8'));
  const dev = neonUrl(sourceEnv.DATABASE_URL, 'packages/db/.env', true);
  const prod = neonUrl(env.DATABASE_URL, 'DATABASE_URL de producción', !values.apply);
  if (dev.pathname !== '/dev' || prod.pathname === '/dev' || prod.hostname === dev.hostname) {
    throw new PilotError('Origen y destino deben ser proyectos Neon distintos. El origen debe ser dev.');
  }
  const sourceClient = postgres({ contractJson, url: dev.href });
  const destination = postgres({ contractJson, url: prod.href });
  const safeTarget = { sourceDatabase: decodeURIComponent(dev.pathname.slice(1)), targetDatabase: decodeURIComponent(prod.pathname.slice(1)) };
  try {
    const source = await sourceClient.transaction((tx) => readUnoDent(tx.orm));
    if (!values.apply) {
      console.log(JSON.stringify({ ...safeTarget, ...await previewPilot(destination, source, env.PILOT_ADMIN_EMAIL) }, null, 2));
      return;
    }
    const report = await applyPilot(destination, source, {
      adminEmail: env.PILOT_ADMIN_EMAIL, adminPassword: env.PILOT_ADMIN_PASSWORD, clinicPassword: env.UNODENT_INITIAL_PASSWORD,
    });
    console.log(JSON.stringify({ ...safeTarget, ...report }, null, 2));
  } finally {
    await Promise.allSettled([sourceClient.close(), destination.close()]);
  }
}

try {
  await run();
} catch (error) {
  if (error instanceof PilotError) console.error(error.message);
  else {
    const codes = [];
    for (let cause = error; cause && codes.length < 5; cause = cause.cause) codes.push(cause.code ?? cause.name);
    console.error(`Falló el comando del piloto (${codes.join(' > ')}). Verifica la conexión y el contrato de ambos entornos.`);
  }
  process.exitCode = 1;
}
