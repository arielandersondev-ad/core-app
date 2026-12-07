"use server";

import { revalidatePath } from "next/cache";
import { getRefreshToken, setSession } from "@/infrastructure/auth/server-session";
import { isUuid } from "@/infrastructure/auth/session";
import { requestBranchSwitch } from "@/infrastructure/auth/session-refresh";
import { requestClientIp } from "@/infrastructure/http/request-client-ip";
import type { SwitchBranchResult } from "@/features/my-clinic/types/branch";
import { switchBranchFailureMessage } from "@/features/my-clinic/utils/switch-branch-messages";

/**
 * Cambia la sucursal activa (HAG-103): Core valida la asignación y el permiso, rota la
 * sesión y emite un token con la sucursal pedida. Las cookies se reemiten aquí, en el
 * servidor; la última sucursal usada queda guardada con ellas.
 */
export async function switchBranchAction(branchId: string): Promise<SwitchBranchResult> {
  if (!isUuid(branchId)) return { ok: false, message: "Sucursal inválida." };
  const refreshToken = await getRefreshToken();
  if (!refreshToken) {
    // Sesiones sin refresh token (p. ej. personas de desarrollo) no pueden pedir otro token a Core.
    return { ok: false, message: "Tu sesión no permite cambiar de sucursal. Vuelve a iniciar sesión." };
  }
  const outcome = await requestBranchSwitch(refreshToken, branchId, await requestClientIp());
  if (outcome.kind !== "switched") return { ok: false, message: switchBranchFailureMessage(outcome) };
  await setSession(outcome.tokens);
  revalidatePath("/", "layout");
  return { ok: true };
}
