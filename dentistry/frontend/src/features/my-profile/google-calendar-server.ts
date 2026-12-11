import "server-only";
import { getAccessToken } from "@/infrastructure/auth/server-session";
import { serverEnv } from "@/infrastructure/config/server-env";
import { requestBffHeaders } from "@/infrastructure/http/request-client-ip";

export const CALENDAR_STATE_COOKIE = "crowant_calendar_oauth";
export const CALENDAR_CALLBACK = "/api/integrations/google-calendar/callback";

export const calendarCookieOptions = {
  httpOnly: true,
  sameSite: "lax",
  secure: process.env.NODE_ENV === "production",
  path: CALENDAR_CALLBACK,
  maxAge: 600,
} as const;

export async function sendCalendarOAuth(
  operation: "authorize" | "callback", payload: Record<string, string>,
) {
  const token = await getAccessToken();
  if (!token) return new Response(null, { status: 401 });
  return fetch(new URL("/integrations/google-calendar/" + operation, serverEnv.dentistryApiUrl), {
    method: "POST",
    headers: {
      ...await requestBffHeaders(),
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(18_000),
  });
}
