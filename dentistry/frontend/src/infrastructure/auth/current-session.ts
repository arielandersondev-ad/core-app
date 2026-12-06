import "server-only";

import { serverEnv } from "@/infrastructure/config/server-env";
import { requestBffHeaders } from "@/infrastructure/http/request-client-ip";
import type { CurrentSession } from "@/infrastructure/auth/session";
import { isSessionPlan } from "@/shared/plan/plan-access";

const isOptionalText = (value: unknown) => value === undefined || value === null || typeof value === "string";

/** `activeBranch` es opcional para tolerar un backend anterior a HAG-103. */
function isOptionalActiveBranch(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  if (typeof value !== "object") return false;
  const branch = value as { id?: unknown; name?: unknown };
  return typeof branch.id === "string" && isOptionalText(branch.name);
}

function isCurrentSession(value: unknown): value is CurrentSession {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<CurrentSession>;
  return typeof candidate.user?.id === "string" &&
    isOptionalText(candidate.user.firstName) &&
    isOptionalText(candidate.user.lastName) &&
    isOptionalText(candidate.context?.organizationName) &&
    isOptionalActiveBranch(candidate.context?.activeBranch) &&
    typeof candidate.context?.membershipId === "string" &&
    typeof candidate.context?.organizationId === "string" &&
    Array.isArray(candidate.context?.branchIds) &&
    candidate.context.branchIds.every((id) => typeof id === "string") &&
    Array.isArray(candidate.permissions) &&
    candidate.permissions.every((permission) => typeof permission === "string") &&
    isSessionPlan(candidate.plan);
}

export async function getCurrentSession(token: string): Promise<CurrentSession | null> {
  const response = await fetch(new URL("/auth/me", serverEnv.dentistryApiUrl), {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json", ...(await requestBffHeaders()) },
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  if (response.status === 401 || response.status === 403) return null;
  if (!response.ok) throw new Error("No se pudo verificar la sesión de Dentistry.");
  const session: unknown = await response.json();
  if (!isCurrentSession(session)) throw new Error("Respuesta de sesión inválida.");
  return session;
}
