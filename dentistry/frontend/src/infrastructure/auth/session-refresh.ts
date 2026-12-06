import {
  isUuid,
  lastUsedBranchFields,
  parseSessionTokens,
  type LastUsedBranch,
  type SessionTokens,
} from "./session";

export type RefreshOutcome =
  | { kind: "renewed"; tokens: SessionTokens }
  /** Core rechazó el refresh token: la sesión terminó. */
  | { kind: "invalid" }
  /** Otra petición del mismo navegador está rotando la sesión. */
  | { kind: "busy" }
  /** Servicio caído, sin configurar o respuesta inesperada: no se cierra la sesión. */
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
 * usa la primera asignada.
 */
export async function requestSessionRefresh(
  refreshToken: string,
  lastUsed?: LastUsedBranch | null,
): Promise<RefreshOutcome> {
  const url = authUrl("/auth/dentistry/refresh");
  if (!url) return { kind: "unavailable" };
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ refresh_token: refreshToken, ...lastUsedBranchFields(lastUsed) }),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.status === 400 || response.status === 401 || response.status === 403) return { kind: "invalid" };
    if (response.status === 409) return { kind: "busy" };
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
  | { kind: "unavailable" };

/**
 * Cambio explícito de sucursal (HAG-103). Core rota la sesión y emite un token con la
 * sucursal pedida; si la rechaza (403) no rota nada y la sesión actual sigue sirviendo.
 */
export async function requestBranchSwitch(refreshToken: string, branchId: string): Promise<BranchSwitchOutcome> {
  const url = authUrl("/auth/dentistry/switch-branch");
  if (!url || !isUuid(branchId)) return { kind: "unavailable" };
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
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
    if (!response.ok) return { kind: "unavailable" };
    const tokens = parseSessionTokens(await response.json());
    return tokens ? { kind: "switched", tokens } : { kind: "unavailable" };
  } catch {
    return { kind: "unavailable" };
  }
}

/** Revoca la sesión en Core. Nunca lanza: el logout local debe completarse igual. */
export async function requestSessionRevocation(refreshToken: string): Promise<void> {
  const url = authUrl("/auth/logout");
  if (!url) return;
  try {
    await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: refreshToken }),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    // Sin conexión la sesión vencerá por sí sola; las cookies se limpian igualmente.
  }
}
