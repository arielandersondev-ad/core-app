import { NextResponse, type NextRequest } from "next/server";
import {
  CALENDAR_STATE_COOKIE,
  calendarCookieOptions,
  sendCalendarOAuth,
} from "@/features/my-profile/google-calendar-server";

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const state = params.get("state");
  const code = params.get("code");
  const cookie = request.cookies.get(CALENDAR_STATE_COOKIE)?.value;
  let result = "error";
  if (state && state.length <= 2048 && state === cookie) {
    if (params.get("error") === "access_denied") {
      result = "denied";
    } else if (code && code.length <= 2048) {
      try {
        const response = await sendCalendarOAuth("callback", { code, state });
        if (response.ok) result = "connected";
        else if (response.status === 401) result = "session-ended";
        else if (response.status === 409 || response.status === 403) {
          const body = await response.json().catch(() => null) as { code?: string } | null;
          if (body?.code === "GOOGLE_CALENDAR_ACCOUNT_MISMATCH") result = "different-account";
          if (body?.code === "MODULE_NOT_IN_PLAN") result = "plan-unavailable";
        }
      } catch {
        result = "error";
      }
    }
  }
  const destination = new URL("/my-profile", request.nextUrl.origin);
  destination.searchParams.set("calendar", result);
  const response = NextResponse.redirect(destination, 303);
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  if (state && state === cookie) {
    response.cookies.set(CALENDAR_STATE_COOKIE, "", { ...calendarCookieOptions, maxAge: 0 });
  }
  return response;
}
