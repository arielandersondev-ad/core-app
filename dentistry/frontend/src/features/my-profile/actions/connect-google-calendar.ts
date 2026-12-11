"use server";

import { cookies } from "next/headers";
import {
  CALENDAR_STATE_COOKIE,
  calendarCookieOptions,
  sendCalendarOAuth,
} from "@/features/my-profile/google-calendar-server";

export async function connectGoogleCalendar() {
  try {
    const response = await sendCalendarOAuth("authorize", {});
    if (!response.ok) return { error: "No se pudo iniciar la conexión con Google Calendar." };
    const data = await response.json() as { authorizationUrl: string; state: string };
    const destination = URL.parse(data.authorizationUrl);
    if (!destination || destination.origin !== "https://accounts.google.com" ||
        destination.pathname !== "/o/oauth2/v2/auth" || typeof data.state !== "string" ||
        !/^[\w-]{16,2048}$/.test(data.state) ||
        destination.searchParams.get("state") !== data.state) {
      return { error: "Google Calendar no devolvió una autorización válida." };
    }
    (await cookies()).set(CALENDAR_STATE_COOKIE, data.state, calendarCookieOptions);
    return { url: destination.toString() };
  } catch {
    return { error: "No se pudo iniciar la conexión con Google Calendar." };
  }
}
