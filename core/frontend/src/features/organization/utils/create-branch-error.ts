import { isAxiosError } from 'axios';
import { TOO_MANY_REQUESTS_MESSAGE } from '@/infrastructure/http/rate-limit';

type BackendError = { code?: unknown; message?: unknown; limit?: unknown };

/** Mensaje para cada error de POST /branches/create (HAG-128). */
export function createBranchErrorMessage(error: unknown): string {
  if (!isAxiosError<BackendError>(error)) {
    return 'No se pudo crear la sucursal. Inténtalo de nuevo.';
  }
  const data = error.response?.data;
  switch (data?.code) {
    case 'PLAN_LIMIT_REACHED':
      return typeof data.limit === 'number'
        ? `El plan de la organización permite hasta ${data.limit} sucursales y ya están todas en uso. Cambia el plan para añadir más.`
        : 'El plan de la organización no permite más sucursales.';
    case 'BRANCH_CODE_ALREADY_EXISTS':
      return 'Ya existe una sucursal con ese código en la organización. Usa otro código.';
    case 'INVALID_TIMEZONE':
      return 'La zona horaria no es válida.';
    case 'ORGANIZATION_NOT_FOUND':
      return 'La organización ya no existe o no está activa.';
  }
  const status = error.response?.status;
  if (status === 400) {
    // Errores de validación del cuerpo: Nest devuelve la lista de mensajes.
    const message = data?.message;
    const detail = Array.isArray(message) ? message.join(' · ') : typeof message === 'string' ? message : '';
    return detail ? `Revisa los datos: ${detail}` : 'Revisa los datos de la sucursal.';
  }
  if (status === 401) return 'Tu sesión expiró. Vuelve a iniciar sesión.';
  if (status === 403) return 'No tienes permiso para crear sucursales.';
  if (status === 429) return TOO_MANY_REQUESTS_MESSAGE;
  return 'No se pudo crear la sucursal. Inténtalo de nuevo.';
}
