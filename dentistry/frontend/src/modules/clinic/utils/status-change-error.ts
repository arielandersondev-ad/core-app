import { ApiError } from "@/infrastructure/http/api-error";

export const GENERIC_STATUS_CHANGE_ERROR = "No se pudo actualizar el estado de la cita. Inténtalo nuevamente.";

/**
 * Mensaje para el usuario tras un cambio de estado fallido. El backend responde las reglas de
 * negocio como `{ statusCode, code, message }` con un 4xx: ese `message` es apto para mostrar.
 * Un 5xx, un corte de red o cualquier otro error nunca muestran texto del servidor.
 */
export function statusChangeErrorMessage(error: unknown): string {
  if (error instanceof ApiError && error.status >= 400 && error.status < 500) {
    const message = error.message.trim();
    if (message) return message;
  }
  return GENERIC_STATUS_CHANGE_ERROR;
}
