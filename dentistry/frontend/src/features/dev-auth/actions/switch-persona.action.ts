"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { setSession, clearAccessToken } from "@/infrastructure/auth/server-session";
import { DEV_PERSONAS } from "../types/personas";
import { DevExchangeError, exchangeDevUser } from "../services/dev-exchange.service";

export async function switchPersonaAction(personaId: string, currentPath = "/agenda"): Promise<{ error: string } | void> {
  if (process.env.NODE_ENV !== "development") {
    throw new Error("El Dev Persona Switcher solo está disponible en modo de desarrollo.");
  }

  if (personaId === "logout") {
    await clearAccessToken();
    revalidatePath("/", "layout");
    redirect("/login");
  }

  const persona = DEV_PERSONAS[personaId];
  if (!persona) {
    throw new Error(`Persona '${personaId}' desconocida.`);
  }

  try {
    await setSession(await exchangeDevUser(persona.sub, persona.branchIds[0]));
  } catch (cause) {
    const error = cause instanceof DevExchangeError ? cause.message : "No se pudo abrir la sesión de desarrollo.";
    return { error };
  }

  revalidatePath("/", "layout");

  // Si estamos en login o landing, llevar directamente a /agenda
  if (!currentPath || currentPath === "/login" || currentPath === "/landing" || currentPath === "/") {
    redirect("/agenda");
  } else {
    redirect(currentPath);
  }
}
