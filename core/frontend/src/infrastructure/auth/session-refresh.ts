import { env } from "@/infrastructure/config/env";
import { parseSessionTokens, type SessionTokens } from "./session";
import { bffHeaders } from "@/infrastructure/http/client-ip";

export type RefreshOutcome =
  | { kind: "renewed"; tokens: SessionTokens }
  /** El backend rechazó el refresh token: la sesión terminó. */
  | { kind: "invalid" }
  /** Otra petición del mismo navegador está rotando la sesión. */
  | { kind: "busy" }
  /** Backend caído, 429 o respuesta inesperada: no se debe cerrar la sesión. */
  | { kind: "unavailable" };

const REFRESH_TIMEOUT_MS = 10_000;

/**
 * Rota el refresh token contra Core. Sin `server-only` para poder usarse desde proxy.ts.
 * `clientIp` es la IP del navegador que se reenvía a Core (HAG-124).
 */
export async function requestSessionRefresh(refreshToken: string, clientIp?: string | null): Promise<RefreshOutcome> {
  try {
    const response = await fetch(new URL("/auth/refresh", env.apiUrl), {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json", ...bffHeaders(clientIp) },
      body: JSON.stringify({ refresh_token: refreshToken }),
      cache: "no-store",
      signal: AbortSignal.timeout(REFRESH_TIMEOUT_MS),
    });
    if (response.status === 401 || response.status === 403 || response.status === 400) {
      return { kind: "invalid" };
    }
    if (response.status === 409) return { kind: "busy" };
    // 429 (límite de renovaciones) tampoco termina la sesión: el access vigente sigue sirviendo.
    if (!response.ok) return { kind: "unavailable" };

    const tokens = parseSessionTokens(await response.json());
    return tokens ? { kind: "renewed", tokens } : { kind: "unavailable" };
  } catch {
    return { kind: "unavailable" };
  }
}

/** Revoca la sesión en Core. Nunca lanza: el logout local debe completarse igual. */
export async function requestSessionRevocation(refreshToken: string, clientIp?: string | null): Promise<void> {
  try {
    await fetch(new URL("/auth/logout", env.apiUrl), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...bffHeaders(clientIp) },
      body: JSON.stringify({ refresh_token: refreshToken }),
      cache: "no-store",
      signal: AbortSignal.timeout(REFRESH_TIMEOUT_MS),
    });
  } catch {
    // Sin conexión con el backend la sesión vencerá por sí sola; se limpian las cookies igualmente.
  }
}
