import 'server-only';
import { cache } from 'react';
import { AUTH_ENDPOINTS } from '@/features/auth/api/endpoints';
import type { CurrentSession } from '@/features/auth/types/current-session';
import { env } from '@/infrastructure/config/env';
import { getSessionToken } from '@/infrastructure/auth/server-session';
import { requestBffHeaders } from '@/infrastructure/http/request-client-ip';

const REQUEST_TIMEOUT_MS = 10_000;

/**
 * Usuario y permisos de Core de la sesión actual, leídos del backend con el token de la
 * cookie httpOnly (nunca llega al navegador). Memorizado por petición con React.cache.
 * Devuelve null si no hay sesión o el backend no responde: la interfaz oculta entonces las
 * acciones que dependen de permisos, y el backend sigue decidiendo.
 */
export const getCurrentSession = cache(async (): Promise<CurrentSession | null> => {
  const token = await getSessionToken();
  if (!token) return null;
  try {
    const response = await fetch(new URL(AUTH_ENDPOINTS.me, env.apiUrl), {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', ...(await requestBffHeaders()) },
      cache: 'no-store',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) return null;
    const data = (await response.json()) as {
      user?: { id?: unknown; email?: unknown; firstName?: unknown; lastName?: unknown };
      context?: { organizationId?: unknown };
      permissions?: unknown;
    };
    if (typeof data?.user?.id !== 'string' || !Array.isArray(data.permissions)) return null;
    const text = (value: unknown) => (typeof value === 'string' ? value : '');
    return {
      userId: data.user.id,
      email: text(data.user.email),
      firstName: text(data.user.firstName),
      lastName: text(data.user.lastName),
      organizationId: typeof data.context?.organizationId === 'string' ? data.context.organizationId : null,
      permissions: data.permissions.filter((code): code is string => typeof code === 'string'),
    };
  } catch {
    return null;
  }
});
