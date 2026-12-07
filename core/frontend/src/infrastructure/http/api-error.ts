import { isAxiosError } from 'axios';
import { TOO_MANY_REQUESTS_MESSAGE } from '@/infrastructure/http/rate-limit';

type ApiErrorBody = { code?: unknown; message?: unknown; permission?: unknown };

/** `code` del cuerpo de error del backend, o null. */
export function apiErrorCode(error: unknown): string | null {
  if (!isAxiosError<ApiErrorBody>(error)) return null;
  const code = error.response?.data?.code;
  return typeof code === 'string' ? code : null;
}

/**
 * Mensaje en español para cualquier error de una llamada al backend (HAG-145). Nunca
 * devuelve el texto de axios («Request failed with status code 403»): cada pantalla
 * conserva sus mensajes por `code` y usa este como respaldo.
 * - 403 con `permission` (guard de Core): nombra el permiso que falta.
 * - 401, 429, sin conexión o tiempo agotado y 5xx: mensajes fijos.
 * - Otros 4xx: el `message` del backend si es texto (los backends responden en español);
 *   si no, `fallback`.
 */
export function apiErrorMessage(error: unknown, fallback: string): string {
  if (!isAxiosError<ApiErrorBody>(error)) return fallback;

  const response = error.response;
  if (!response) {
    return error.code === 'ECONNABORTED'
      ? 'El servidor tardó demasiado en responder. Inténtalo de nuevo.'
      : 'No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo.';
  }

  const data = response.data;
  const message = typeof data?.message === 'string' && data.message.trim() ? data.message : null;
  const status = response.status;

  if (status === 401) return 'Tu sesión expiró. Vuelve a iniciar sesión.';
  if (status === 403) {
    if (typeof data?.permission === 'string') {
      return `Te falta el permiso «${data.permission}». Pídelo a un administrador de Core.`;
    }
    return message ?? 'No tienes permiso para realizar esta acción.';
  }
  if (status === 429) return TOO_MANY_REQUESTS_MESSAGE;
  if (status >= 500) return 'El servidor tuvo un problema. Inténtalo de nuevo en unos minutos.';
  return message ?? fallback;
}
