/**
 * Configuración obligatoria en producción (HAG-132). Fuera de producción no exige nada.
 * Sin dependencias de `process.env` al importar, para poder probarla con cualquier entorno.
 */

type Env = Record<string, string | undefined>;

/** Igual que MIN_BFF_SECRET_LENGTH de http-security.config.ts. */
const MIN_BFF_SECRET_LENGTH = 32;
/** Igual que MIN_INTERNAL_SERVICE_SECRET_LENGTH de internal-service.guard.ts. */
const MIN_INTERNAL_SERVICE_SECRET_LENGTH = 32;

/**
 * Modos de `sslmode` que obligan a usar TLS. `pg` (driver de @prisma/orm-postgres) trata
 * `require` y `verify-ca` como `verify-full` (verifica certificado y nombre) salvo con
 * `uselibpqcompat=true`; `prefer` puede caer a texto plano en libpq y `no-verify`/`disable`
 * no protegen la conexión, así que no se aceptan.
 */
const TLS_SSL_MODES = new Set(['require', 'verify-ca', 'verify-full']);

/** true si la URL de PostgreSQL obliga a conectar por TLS. */
export function databaseUrlRequiresTls(databaseUrl: string): boolean {
  let url: URL;
  try {
    url = new URL(databaseUrl);
  } catch {
    return false;
  }
  const sslmode = url.searchParams.get('sslmode')?.trim().toLowerCase();
  if (sslmode !== undefined) return TLS_SSL_MODES.has(sslmode);
  // Sin sslmode, `pg` activa TLS (verificando el certificado) con ssl=true o ssl=1.
  const ssl = url.searchParams.get('ssl')?.trim().toLowerCase();
  return ssl === 'true' || ssl === '1';
}

/** Problemas de configuración que impiden arrancar en producción; vacío si no hay. */
export function productionConfigErrors(env: Env): string[] {
  if ((env.NODE_ENV ?? 'development') !== 'production') return [];

  const errors: string[] = [];
  const secret = env.BFF_SHARED_SECRET?.trim() ?? '';
  if (!secret) {
    errors.push(
      `BFF_SHARED_SECRET es obligatorio en producción (al menos ${MIN_BFF_SECRET_LENGTH} caracteres, el mismo valor en los backends y los frontends)`,
    );
  } else if (secret.length < MIN_BFF_SECRET_LENGTH) {
    errors.push(`BFF_SHARED_SECRET debe tener al menos ${MIN_BFF_SECRET_LENGTH} caracteres`);
  }

  const databaseUrl = env.DATABASE_URL?.trim() ?? '';
  if (databaseUrl && !databaseUrlRequiresTls(databaseUrl)) {
    errors.push(
      'DATABASE_URL debe usar TLS en producción: añade sslmode=require (o verify-ca / verify-full) a la cadena de conexión',
    );
  }

  // HAG-146: la IA es opcional; si se activa con HF_TOKEN, su ruta interna necesita secreto.
  if (env.HF_TOKEN?.trim()) {
    const internalSecret = env.CORE_INTERNAL_SERVICE_SECRET?.trim() ?? '';
    if (internalSecret.length < MIN_INTERNAL_SERVICE_SECRET_LENGTH) {
      errors.push(
        `CORE_INTERNAL_SERVICE_SECRET es obligatorio con HF_TOKEN en producción (al menos ${MIN_INTERNAL_SERVICE_SECRET_LENGTH} caracteres, el mismo valor en Core y en los backends de los verticales)`,
      );
    }
  }
  return errors;
}

/** Lanza un único error con todos los problemas, para corregirlos de una vez. */
export function assertProductionConfig(env: Env): void {
  const errors = productionConfigErrors(env);
  if (errors.length > 0) {
    throw new Error(`Configuración de producción incompleta:\n- ${errors.join('\n- ')}`);
  }
}
