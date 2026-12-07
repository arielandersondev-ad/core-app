import type { TokenAudience } from '../contracts/token-audience.js';

/**
 * Códigos de evento de autenticación (HAG-107). Siguen la convención de AuditLog:
 * `<RECURSO>_<VERBO EN PASADO>`.
 */
export const AUTH_AUDIT_ACTIONS = {
  loginSucceeded: 'AUTH_LOGIN_SUCCEEDED',
  loginFailed: 'AUTH_LOGIN_FAILED',
  loggedOut: 'AUTH_LOGGED_OUT',
  loggedOutAll: 'AUTH_LOGGED_OUT_ALL',
  branchSwitched: 'AUTH_BRANCH_SWITCHED',
} as const;

export type AuthAuditAction = (typeof AUTH_AUDIT_ACTIONS)[keyof typeof AUTH_AUDIT_ACTIONS];

/** Motivo de un login rechazado. Ninguno distingue "no existe" de "contraseña incorrecta". */
export type LoginFailureReason = 'INVALID_CREDENTIALS' | 'VERTICAL_ACCESS_DENIED';

export type AuthClientContext = {
  ipAddress: string | null;
  userAgent: string | null;
};

type AuditMetadataValue = string | number | boolean | null | string[];

/**
 * Evento de auditoría de autenticación. Nunca lleva contraseñas, hashes, refresh tokens
 * ni el correo en claro (el diccionario excluye secretos del AuditLog).
 */
export type AuthAuditEvent = {
  action: AuthAuditAction;
  /** Usuario autenticado que actúa; null cuando el intento no identificó a nadie. */
  userId: string | null;
  organizationId: string | null;
  actorMembershipId: string | null;
  branchId: string | null;
  resource: 'AuthSession' | 'User';
  resourceId: string | null;
  client: AuthClientContext;
  audience: TokenAudience | null;
  metadata?: Record<string, AuditMetadataValue>;
};

/**
 * Escritor de eventos de autenticación fuera de una transacción de negocio (login).
 * Logout, logout-all y el cambio de sucursal se auditan en la misma transacción que
 * la sesión, a través de AuthSessionRepository.
 */
export abstract class AuthAuditLog {
  abstract record(event: AuthAuditEvent): Promise<void>;
}
