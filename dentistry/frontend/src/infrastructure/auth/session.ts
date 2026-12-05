import type { SessionPlan } from "@/shared/plan/plan-access";

export const DENTISTRY_ACCESS_COOKIE = "crowant_dentistry_access";
export const DENTISTRY_REFRESH_COOKIE = "crowant_dentistry_refresh";
/**
 * Última sucursal usada (HAG-103). Es solo una preferencia que el BFF manda a Core al
 * iniciar sesión y al renovar; Core la valida y, si ya no sirve, usa la primera asignada.
 */
export const DENTISTRY_BRANCH_COOKIE = "crowant_dentistry_branch";
export const BRANCH_COOKIE_MAX_AGE_SECONDS = 180 * 24 * 60 * 60;
/** Permiso de Core para ver "Mi clínica" y cambiar de sucursal. */
export const BRANCH_SWITCH_PERMISSION = "dentistry:branches:switch";
export const ACCESS_MAX_AGE_SECONDS = 1800;
export const REFRESH_MAX_AGE_SECONDS = 7 * 24 * 60 * 60;
/** Margen antes del vencimiento del access token en que se renueva de forma proactiva. */
export const REFRESH_LEEWAY_SECONDS = 60;

export type CurrentSession = {
  /** Nombres solo para mostrar; null si Core no los tiene. */
  user: { id: string; firstName?: string | null; lastName?: string | null };
  context: {
    membershipId: string;
    organizationId: string;
    organizationName?: string | null;
    /** Desde HAG-103 contiene una sola sucursal: la activa. */
    branchIds: string[];
    /** Sucursal activa con su nombre; null si la membresía no tiene ninguna. */
    activeBranch?: { id: string; name: string | null } | null;
    /** Zona IANA de la organización; respaldo cuando la sucursal no tiene una. */
    timeZone?: string;
    /** Zona IANA de cada sucursal autorizada. */
    branchTimeZones?: Record<string, string>;
  };
  permissions: string[];
  /** Plan vigente de la organización; null cuando no hay ninguno. */
  plan: SessionPlan | null;
};

export type SessionTokens = {
  accessToken: string;
  accessExpiresIn: number;
  refreshToken: string;
  refreshExpiresIn: number;
};

function isPositiveInteger(value: unknown, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= max;
}

/** Valida la respuesta de login/refresh de Core para Dentistry. */
export function parseSessionTokens(payload: unknown): SessionTokens | null {
  if (!payload || typeof payload !== "object") return null;
  const data = payload as Record<string, unknown>;
  if (
    typeof data.access_token !== "string" || !data.access_token ||
    data.token_type !== "Bearer" ||
    !isPositiveInteger(data.expires_in, ACCESS_MAX_AGE_SECONDS) ||
    typeof data.refresh_token !== "string" || !data.refresh_token || data.refresh_token.length > 128
  ) {
    return null;
  }
  return {
    accessToken: data.access_token,
    accessExpiresIn: data.expires_in,
    refreshToken: data.refresh_token,
    refreshExpiresIn: isPositiveInteger(data.refresh_expires_in, REFRESH_MAX_AGE_SECONDS)
      ? data.refresh_expires_in
      : data.expires_in,
  };
}

export function sessionCookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge,
    priority: "high",
  } as const;
}

const UUID_PATTERN = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

/**
 * Cookies httpOnly que materializan una sesión; se usan en Server Actions y en el proxy.
 * Incluye la última sucursal usada cuando el token trae una.
 */
export function sessionCookies(tokens: SessionTokens) {
  const cookies: { name: string; value: string; options: ReturnType<typeof sessionCookieOptions> }[] = [
    { name: DENTISTRY_ACCESS_COOKIE, value: tokens.accessToken, options: sessionCookieOptions(tokens.accessExpiresIn) },
    { name: DENTISTRY_REFRESH_COOKIE, value: tokens.refreshToken, options: sessionCookieOptions(tokens.refreshExpiresIn) },
  ];
  const branchId = accessTokenBranchId(tokens.accessToken);
  if (branchId) {
    cookies.push({ name: DENTISTRY_BRANCH_COOKIE, value: branchId, options: sessionCookieOptions(BRANCH_COOKIE_MAX_AGE_SECONDS) });
  }
  return cookies;
}

/** Payload del access token sin verificar la firma: solo decide UX, nunca autoriza. */
function accessTokenPayload(token: string | undefined): Record<string, unknown> | null {
  if (!token) return null;
  try {
    const encoded = token.split(".")[1];
    if (!encoded) return null;
    const normalized = encoded.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(encoded.length / 4) * 4, "=");
    const payload: unknown = JSON.parse(atob(normalized));
    return payload && typeof payload === "object" ? (payload as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Segundos restantes del access token según su claim exp (sin verificar firma: solo decide UX). */
export function accessTokenSecondsLeft(token: string | undefined): number {
  const exp = accessTokenPayload(token)?.exp;
  if (typeof exp !== "number") return 0;
  return Math.max(0, Math.floor(exp - Date.now() / 1000));
}

/** Sucursal activa del access token (la primera y única de `branchIds`), o null. */
export function accessTokenBranchId(token: string | undefined): string | null {
  const branchIds = accessTokenPayload(token)?.branchIds;
  const first = Array.isArray(branchIds) ? branchIds[0] : undefined;
  return isUuid(first) ? first : null;
}
