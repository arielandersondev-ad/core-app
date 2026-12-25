import { ApiError } from "@/infrastructure/http/api-error";

/** Código estable con el que el backend rechaza un módulo que el plan no incluye. */
export const MODULE_NOT_IN_PLAN_CODE = "MODULE_NOT_IN_PLAN";

export const MODULE_NOT_IN_PLAN_TITLE = "No incluido en tu plan";
export const MODULE_NOT_IN_PLAN_MESSAGE =
  "Este módulo no forma parte del plan de tu organización. Mejora tu plan para habilitarlo.";
export const NO_ACTIVE_PLAN_MESSAGE =
  "Tu organización no tiene un plan vigente. Contacta al administrador.";

/** El backend rechazó la operación porque el plan no incluye el módulo. */
export function isModuleNotInPlanError(error: unknown): boolean {
  return error instanceof ApiError && error.code === MODULE_NOT_IN_PLAN_CODE;
}

/**
 * Texto para el usuario. Sin plan en la sesión (`hasPlan` false) la causa es que la
 * organización no tiene plan vigente: el frontend no puede restringir por adelantado.
 */
export function moduleNotInPlanMessage(hasPlan: boolean): string {
  return hasPlan ? MODULE_NOT_IN_PLAN_MESSAGE : NO_ACTIVE_PLAN_MESSAGE;
}

/**
 * Política de reintentos de las consultas: un único reintento ante fallos de red o
 * del servidor (5xx). Salvo timeout, los 4xx —incluido MODULE_NOT_IN_PLAN— no cambian al reintentar.
 */
export function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  if (failureCount >= 1) return false;
  if (!(error instanceof ApiError)) return true;
  return isUnavailable(error);
}

export function isUnavailable(error: unknown): boolean {
  return error instanceof ApiError && !isModuleNotInPlanError(error) &&
    (error.status === 0 || error.status === 408 || error.status >= 500);
}
