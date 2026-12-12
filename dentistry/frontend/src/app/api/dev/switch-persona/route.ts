import { NextRequest, NextResponse } from "next/server";
import { setSession, clearAccessToken } from "@/infrastructure/auth/server-session";
import { DEV_PERSONAS } from "@/features/dev-auth/types/personas";
import { DevExchangeError, exchangeDevUser } from "@/features/dev-auth/services/dev-exchange.service";

export async function GET(request: NextRequest) {
  if (process.env.NODE_ENV !== "development") {
    return NextResponse.json({ error: "Disponible solo en desarrollo." }, { status: 403 });
  }

  const as = request.nextUrl.searchParams.get("as") ?? "owner";
  const returnTo = request.nextUrl.searchParams.get("returnTo") ?? "/agenda";

  if (as === "logout") {
    await clearAccessToken();
    return NextResponse.redirect(new URL("/login", request.nextUrl.origin));
  }

  const persona = DEV_PERSONAS[as];
  if (!persona) {
    return NextResponse.json(
      { error: `Persona '${as}' desconocida. Opciones: ${Object.keys(DEV_PERSONAS).join(", ")}` },
      { status: 400 },
    );
  }

  try {
    await setSession(await exchangeDevUser(persona.sub, persona.branchIds[0]));
  } catch (cause) {
    const error = cause instanceof DevExchangeError ? cause.message : "No se pudo abrir la sesión de desarrollo.";
    return NextResponse.json({ error }, { status: 403 });
  }

  return NextResponse.redirect(new URL(returnTo, request.nextUrl.origin));
}
