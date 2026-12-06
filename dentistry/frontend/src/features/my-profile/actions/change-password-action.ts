"use server";

import { redirect } from "next/navigation";
import { clearAccessToken, getLastUsedBranch, getRefreshToken, setSession } from "@/infrastructure/auth/server-session";
import { requestPasswordChange } from "@/infrastructure/auth/session-refresh";
import { requestClientIp } from "@/infrastructure/http/request-client-ip";
import type { ChangePasswordResult } from "@/features/my-profile/types/password";
import { passwordChangeFailureMessage } from "@/features/my-profile/utils/password-messages";

/**
 * Cambia la contraseña (HAG-123). Core revoca todas las sesiones anteriores, incluida esta,
 * y emite una nueva: las cookies se reemiten aquí antes de responder.
 */
export async function changePasswordAction(
  currentPassword: string,
  newPassword: string,
): Promise<ChangePasswordResult> {
  if (typeof currentPassword !== "string" || typeof newPassword !== "string") {
    return { ok: false, message: "Los datos ingresados no son válidos. Revísalos e inténtalo de nuevo." };
  }
  const refreshToken = await getRefreshToken();
  if (!refreshToken) {
    // Sesiones sin refresh token (p. ej. personas de desarrollo) no pueden cambiar la contraseña.
    return { ok: false, message: "Tu sesión no permite cambiar la contraseña. Vuelve a iniciar sesión." };
  }
  if (!currentPassword || !newPassword) return { ok: false, message: "Ingresa tu contraseña actual y la nueva." };

  const outcome = await requestPasswordChange(
    refreshToken,
    currentPassword,
    newPassword,
    await getLastUsedBranch(),
    await requestClientIp(),
  );
  if (outcome.kind === "changed") {
    await setSession(outcome.tokens);
    return { ok: true };
  }
  if (outcome.kind === "invalid") {
    await clearAccessToken();
    redirect("/login?reason=session-ended");
  }
  if (outcome.kind === "locked") {
    await clearAccessToken();
    redirect("/login?reason=account-locked");
  }
  return { ok: false, message: passwordChangeFailureMessage(outcome) };
}
