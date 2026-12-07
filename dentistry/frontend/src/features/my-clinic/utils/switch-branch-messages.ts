import type { BranchSwitchOutcome } from "@/infrastructure/auth/session-refresh";
import { TOO_MANY_REQUESTS_MESSAGE } from "@/infrastructure/http/rate-limit";

/** Mensaje para la persona usuaria según la respuesta de Core al cambiar de sucursal. */
export function switchBranchFailureMessage(outcome: Exclude<BranchSwitchOutcome, { kind: "switched" }>): string {
  switch (outcome.kind) {
    case "forbidden":
      return outcome.code === "BRANCH_SWITCH_FORBIDDEN"
        ? "No tienes permiso para cambiar de sucursal."
        : "Esa sucursal ya no está asignada a tu cuenta o no está activa.";
    case "bad_request":
      return "No se pudo cambiar de sucursal. Recarga la página e inténtalo de nuevo.";
    case "invalid":
      return "Tu sesión venció. Vuelve a iniciar sesión para cambiar de sucursal.";
    case "busy":
      return "La sesión se está renovando. Inténtalo de nuevo en unos segundos.";
    case "rate_limited":
      return TOO_MANY_REQUESTS_MESSAGE;
    default:
      return "No se pudo cambiar de sucursal. Inténtalo nuevamente.";
  }
}
