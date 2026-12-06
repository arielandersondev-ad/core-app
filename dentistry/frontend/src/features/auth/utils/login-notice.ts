/** Avisos que el login muestra según `?reason=` (lista blanca; cualquier otro valor se ignora). */
const NOTICES: Record<string, string> = {
  "session-ended": "Tu sesión terminó. Inicia sesión nuevamente.",
  "account-locked": "Por seguridad se cerró tu sesión. Inténtalo más tarde.",
};

export function loginNotice(reason: string | undefined): string | null {
  return reason && Object.hasOwn(NOTICES, reason) ? NOTICES[reason] : null;
}
