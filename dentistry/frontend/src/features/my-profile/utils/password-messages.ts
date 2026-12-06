import type { PasswordChangeOutcome, PasswordRule } from "@/infrastructure/auth/session-refresh";
import { TOO_MANY_REQUESTS_MESSAGE } from "@/infrastructure/http/rate-limit";

export const PASSWORD_RULE_MESSAGES: Record<PasswordRule, string> = {
  MIN_LENGTH: "Debe tener al menos 8 caracteres.",
  MAX_BYTES: "Es demasiado larga (máximo 72 bytes).",
  UPPERCASE: "Debe incluir al menos una mayúscula.",
  DIGIT: "Debe incluir al menos un número.",
  CONTAINS_EMAIL: "No puede contener tu correo electrónico.",
  SAME_AS_CURRENT: "Debe ser distinta de la contraseña actual.",
};

/** Mensaje para los desenlaces que no terminan la sesión ni la reemiten. */
export function passwordChangeFailureMessage(
  outcome: Exclude<PasswordChangeOutcome, { kind: "changed" | "invalid" | "locked" }>,
): string {
  switch (outcome.kind) {
    case "policy":
      return `La contraseña nueva no cumple la política. ${outcome.rules.map((rule) => PASSWORD_RULE_MESSAGES[rule]).join(" ")}`;
    case "bad_request":
      return "Los datos ingresados no son válidos. Revísalos e inténtalo de nuevo.";
    case "wrong_password":
      return "La contraseña actual no es correcta.";
    case "busy":
      return "La sesión se está renovando. Inténtalo de nuevo en unos segundos.";
    case "forbidden":
      return "Tu organización no tiene acceso a Dentistry.";
    case "rate_limited":
      return TOO_MANY_REQUESTS_MESSAGE;
    default:
      return "No se pudo cambiar la contraseña. Inténtalo nuevamente.";
  }
}
