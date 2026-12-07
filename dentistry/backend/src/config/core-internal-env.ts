/**
 * Conexión servicio→servicio con Core para la IA de la paleta de comandos (HAG-148).
 *
 * Es opcional: sin `CORE_INTERNAL_URL` o sin `CORE_INTERNAL_SERVICE_SECRET` el
 * backend arranca y `POST /commands/interpret` responde 503
 * `COMMANDS_UNAVAILABLE`. En producción, si la URL está definida, debe ser
 * https y el secreto (el mismo valor que en Core) debe tener al menos 32
 * caracteres. Se lee de `process.env` al usarse para que las pruebas puedan fijarla.
 */

type Source = Readonly<Record<string, string | undefined>>;

/** Igual que MIN_INTERNAL_SERVICE_SECRET_LENGTH de Core (internal-service.guard.ts). */
export const MIN_CORE_INTERNAL_SECRET_LENGTH = 32;

export type CoreInternalConfig = {
  /** Origen y prefijo de Core, sin barra final (p. ej. https://core.example.com). */
  baseUrl: string;
  secret: string;
};

export function parseCoreInternalConfig(source: Source = process.env): CoreInternalConfig | null {
  const rawUrl = source.CORE_INTERNAL_URL?.trim();
  const secret = source.CORE_INTERNAL_SERVICE_SECRET?.trim() || null;
  const production = source.NODE_ENV === 'production';
  if (!rawUrl) return null;

  let url: URL;
  try {
    url = new URL(rawUrl);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
      throw new Error();
    }
  } catch {
    throw new Error('Configuración: CORE_INTERNAL_URL debe ser una URL http(s) válida sin credenciales');
  }
  if (production && url.protocol !== 'https:') {
    throw new Error('Configuración: en producción CORE_INTERNAL_URL debe usar https');
  }
  if (production && (secret === null || secret.length < MIN_CORE_INTERNAL_SECRET_LENGTH)) {
    throw new Error(
      `Configuración: en producción CORE_INTERNAL_SERVICE_SECRET debe tener al menos ${MIN_CORE_INTERNAL_SECRET_LENGTH} caracteres si CORE_INTERNAL_URL está definida`,
    );
  }
  if (secret === null) return null;
  return { baseUrl: url.href.replace(/\/+$/, ''), secret };
}
