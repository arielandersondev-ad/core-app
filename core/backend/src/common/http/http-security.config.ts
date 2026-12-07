/**
 * Configuración HTTP de seguridad (HAG-124): proxy de confianza, secreto BFF→backend y
 * límite global de peticiones. Se lee de `process.env` al usarse (no al importar) para
 * que las pruebas puedan fijar las variables; `main.ts` la valida al arrancar.
 */

type Env = Record<string, string | undefined>;

export type TrustProxySetting = boolean | number | string;

export type GlobalRateLimit = { limit: number; ttlMs: number };

/** Longitud mínima del secreto compartido entre los BFF (Next.js) y los backends. */
export const MIN_BFF_SECRET_LENGTH = 32;

const DEFAULT_GLOBAL_LIMIT = 600;
const DEFAULT_GLOBAL_TTL_SECONDS = 60;

function positiveInteger(env: Env, name: string, fallback: number, max: number): number {
  const raw = env[name]?.trim() || String(fallback);
  const value = Number(raw);
  if (!/^[1-9]\d*$/.test(raw) || !Number.isSafeInteger(value) || value > max) {
    throw new Error(`Configuración: ${name} debe ser un entero entre 1 y ${max}`);
  }
  return value;
}

/**
 * `TRUST_PROXY` se pasa a Express (`trust proxy`). Sin valor no se confía en ningún proxy y
 * `req.ip` es la IP del socket. Admite `true`/`false`, un número de saltos o una lista de
 * IP/CIDR/nombres de Express (`loopback`, `uniquelocal`...).
 */
export function trustProxySetting(env: Env = process.env): TrustProxySetting {
  const raw = env.TRUST_PROXY?.trim();
  if (!raw || raw === 'false') return false;
  if (raw === 'true') return true;
  if (/^\d+$/.test(raw)) {
    const hops = Number(raw);
    if (hops > 10) throw new Error('Configuración: TRUST_PROXY admite como mucho 10 saltos');
    return hops;
  }
  if (!/^[0-9A-Za-z.:/,\s]+$/.test(raw)) {
    throw new Error('Configuración: TRUST_PROXY debe ser true, false, un número de saltos o una lista de IP/CIDR');
  }
  return raw;
}

/** Secreto que autoriza a confiar en la IP de cliente reenviada por el BFF; `null` si no hay. */
export function bffSharedSecret(env: Env = process.env): string | null {
  const secret = env.BFF_SHARED_SECRET?.trim();
  return secret ? secret : null;
}

export function globalRateLimit(env: Env = process.env): GlobalRateLimit {
  return {
    limit: positiveInteger(env, 'RATE_LIMIT_GLOBAL_LIMIT', DEFAULT_GLOBAL_LIMIT, 1_000_000),
    ttlMs: positiveInteger(env, 'RATE_LIMIT_GLOBAL_TTL_SECONDS', DEFAULT_GLOBAL_TTL_SECONDS, 86_400) * 1000,
  };
}

/** Valida todo al arrancar: un valor inválido detiene el servicio en lugar de ignorarse. */
export function httpSecurityConfig(env: Env = process.env) {
  const secret = bffSharedSecret(env);
  // HAG-132: en producción los BFF siempre reenvían la IP del navegador con el secreto; sin
  // él todos los usuarios compartirían la IP de Vercel en límites y auditorías.
  if (secret === null && env.NODE_ENV === 'production') {
    throw new Error(
      `Configuración: BFF_SHARED_SECRET es obligatorio en producción (al menos ${MIN_BFF_SECRET_LENGTH} caracteres)`,
    );
  }
  if (secret !== null && secret.length < MIN_BFF_SECRET_LENGTH) {
    throw new Error(`Configuración: BFF_SHARED_SECRET debe tener al menos ${MIN_BFF_SECRET_LENGTH} caracteres`);
  }
  return {
    trustProxy: trustProxySetting(env),
    bffSecretConfigured: secret !== null,
    globalRateLimit: globalRateLimit(env),
  };
}
