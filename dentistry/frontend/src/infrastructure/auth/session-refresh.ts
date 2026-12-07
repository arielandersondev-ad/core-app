import {
  isUuid,
  lastUsedBranchFields,
  parseSessionTokens,
  type LastUsedBranch,
  type SessionTokens,
} from "./session";
import { bffHeaders } from "@/infrastructure/http/client-ip";

export type RefreshOutcome =
  | { kind: "renewed"; tokens: SessionTokens }
  /** Core rechazó el refresh token: la sesión terminó. */
  | { kind: "invalid" }
  /** Otra petición del mismo navegador está rotando la sesión. */
  | { kind: "busy" }
  /** Servicio caído, sin configurar, 429 o respuesta inesperada: no se cierra la sesión. */
  | { kind: "unavailable" };

const TIMEOUT_MS = 10_000;

// Sin `server-only` ni serverEnv para poder usarse desde proxy.ts.
function authUrl(path: string): URL | null {
  const raw = process.env.AUTH_API_URL;
  if (!raw) return null;
  try {
    const base = new URL(raw);
    return ["http:", "https:"].includes(base.protocol) ? new URL(path, base) : null;
  } catch {
    return null;
  }
}

/**
 * Renueva la sesión de Dentistry. `lastUsed` es la última sucursal usada (cookie propia del
 * BFF) con su usuario: Core la conserva si es de esa sesión y sigue siendo válida; si no,
 * usa la primera asignada. `clientIp` es la IP del navegador que se reenvía a Core (HAG-124).
 */
export async function requestSessionRefresh(
  refreshToken: string,
  lastUsed?: LastUsedBranch | null,
  clientIp?: string | null,
): Promise<RefreshOutcome> {
  const url = authUrl("/auth/dentistry/refresh");
  if (!url) return { kind: "unavailable" };
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json", ...bffHeaders(clientIp) },
      body: JSON.stringify({ refresh_token: refreshToken, ...lastUsedBranchFields(lastUsed) }),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.status === 400 || response.status === 401 || response.status === 403) return { kind: "invalid" };
    if (response.status === 409) return { kind: "busy" };
    // 429 (límite de renovaciones) tampoco termina la sesión: el access vigente sigue sirviendo.
    if (!response.ok) return { kind: "unavailable" };
    const tokens = parseSessionTokens(await response.json());
    return tokens ? { kind: "renewed", tokens } : { kind: "unavailable" };
  } catch {
    return { kind: "unavailable" };
  }
}

export type BranchSwitchOutcome =
  | { kind: "switched"; tokens: SessionTokens }
  /** 403 con código estable de Core: la sucursal no está asignada o falta el permiso. */
  | { kind: "forbidden"; code: "BRANCH_NOT_ASSIGNED" | "BRANCH_SWITCH_FORBIDDEN" | null }
  /** 400: Core rechazó la petición (datos inválidos). La sesión no se tocó y sigue sirviendo. */
  | { kind: "bad_request" }
  /** 401: el refresh token ya no sirve; la sesión terminó. */
  | { kind: "invalid" }
  | { kind: "busy" }
  /** 429 TOO_MANY_REQUESTS: demasiados cambios seguidos; la sesión sigue sirviendo. */
  | { kind: "rate_limited" }
  | { kind: "unavailable" };

/**
 * Cambio explícito de sucursal (HAG-103). Core rota la sesión y emite un token con la
 * sucursal pedida; si la rechaza (403) no rota nada y la sesión actual sigue sirviendo.
 */
export async function requestBranchSwitch(
  refreshToken: string,
  branchId: string,
  clientIp?: string | null,
): Promise<BranchSwitchOutcome> {
  const url = authUrl("/auth/dentistry/switch-branch");
  if (!url || !isUuid(branchId)) return { kind: "unavailable" };
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json", ...bffHeaders(clientIp) },
      body: JSON.stringify({ refresh_token: refreshToken, branchId }),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.status === 403) {
      const body = (await response.json().catch(() => null)) as { code?: unknown } | null;
      const code = body?.code === "BRANCH_NOT_ASSIGNED" || body?.code === "BRANCH_SWITCH_FORBIDDEN" ? body.code : null;
      return { kind: "forbidden", code };
    }
    // Un 400 no significa que la sesión venció (HAG-118): Core rechaza antes de rotar.
    if (response.status === 400) return { kind: "bad_request" };
    if (response.status === 401) return { kind: "invalid" };
    if (response.status === 409) return { kind: "busy" };
    if (response.status === 429) return { kind: "rate_limited" };
    if (!response.ok) return { kind: "unavailable" };
    const tokens = parseSessionTokens(await response.json());
    return tokens ? { kind: "switched", tokens } : { kind: "unavailable" };
  } catch {
    return { kind: "unavailable" };
  }
}

export type PasswordRule = "MIN_LENGTH" | "MAX_BYTES" | "UPPERCASE" | "DIGIT" | "CONTAINS_EMAIL" | "SAME_AS_CURRENT";

const PASSWORD_RULES: readonly PasswordRule[] = [
  "MIN_LENGTH",
  "MAX_BYTES",
  "UPPERCASE",
  "DIGIT",
  "CONTAINS_EMAIL",
  "SAME_AS_CURRENT",
];

export type PasswordChangeOutcome =
  /** Core revocó todas las sesiones anteriores y emitió una nueva. */
  | { kind: "changed"; tokens: SessionTokens }
  /** 400 PASSWORD_POLICY: la contraseña nueva incumple estas reglas. */
  | { kind: "policy"; rules: PasswordRule[] }
  /** 400 sin política: datos inválidos. */
  | { kind: "bad_request" }
  /** 401 INVALID_CURRENT_PASSWORD: la sesión sigue viva. */
  | { kind: "wrong_password" }
  /** 401 INVALID_SESSION (o sin código): la sesión terminó. */
  | { kind: "invalid" }
  /** 423 ACCOUNT_LOCKED: Core bloqueó la cuenta y cerró todas las sesiones. */
  | { kind: "locked" }
  | { kind: "busy" }
  /** 403: la organización no tiene acceso a Dentistry. */
  | { kind: "forbidden" }
  /** 429 TOO_MANY_REQUESTS: demasiados intentos; la sesión sigue viva. */
  | { kind: "rate_limited" }
  | { kind: "unavailable" };

/**
 * Cambio de contraseña (HAG-123). Core valida la actual, aplica la política, revoca todas
 * las sesiones (incluida esta) y emite una nueva conservando la última sucursal usada.
 */
export async function requestPasswordChange(
  refreshToken: string,
  currentPassword: string,
  newPassword: string,
  lastUsed?: LastUsedBranch | null,
  clientIp?: string | null,
): Promise<PasswordChangeOutcome> {
  const url = authUrl("/auth/dentistry/password");
  if (!url) return { kind: "unavailable" };
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json", ...bffHeaders(clientIp) },
      body: JSON.stringify({
        refresh_token: refreshToken,
        currentPassword,
        newPassword,
        ...lastUsedBranchFields(lastUsed),
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.ok) {
      const tokens = parseSessionTokens(await response.json().catch(() => null));
      return tokens ? { kind: "changed", tokens } : { kind: "unavailable" };
    }
    const body = (await response.json().catch(() => null)) as { code?: unknown; rules?: unknown } | null;
    switch (response.status) {
      case 400: {
        if (body?.code !== "PASSWORD_POLICY" || !Array.isArray(body.rules)) return { kind: "bad_request" };
        const rules = PASSWORD_RULES.filter((rule) => (body.rules as unknown[]).includes(rule));
        return rules.length ? { kind: "policy", rules } : { kind: "bad_request" };
      }
      case 401:
        return body?.code === "INVALID_CURRENT_PASSWORD" ? { kind: "wrong_password" } : { kind: "invalid" };
      case 403:
        return { kind: "forbidden" };
      case 409:
        return { kind: "busy" };
      case 423:
        return { kind: "locked" };
      case 429:
        return { kind: "rate_limited" };
      default:
        return { kind: "unavailable" };
    }
  } catch {
    return { kind: "unavailable" };
  }
}

/** Revoca la sesión en Core. Nunca lanza: el logout local debe completarse igual. */
export async function requestSessionRevocation(refreshToken: string, clientIp?: string | null): Promise<void> {
  const url = authUrl("/auth/logout");
  if (!url) return;
  try {
    await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...bffHeaders(clientIp) },
      body: JSON.stringify({ refresh_token: refreshToken }),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    // Sin conexión la sesión vencerá por sí sola; las cookies se limpian igualmente.
  }
}
