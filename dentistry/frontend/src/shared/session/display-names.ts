import type { CurrentSession } from "@/infrastructure/auth/session";

/** Nombre del producto cuando Core no informa el de la organización. */
export const FALLBACK_ORGANIZATION_NAME = "Dentistry";

export function organizationDisplayName(session: Pick<CurrentSession, "context">): string {
  return session.context.organizationName?.trim() || FALLBACK_ORGANIZATION_NAME;
}

/** Primer nombre para el saludo; null si no se conoce. */
export function userFirstName(session: Pick<CurrentSession, "user">): string | null {
  const first = session.user.firstName?.trim().split(/\s+/)[0];
  return first || null;
}

/** Nombre de la sucursal activa para la barra superior; null si no hay sucursal. */
export function activeBranchLabel(session: Pick<CurrentSession, "context">): string | null {
  const branch = session.context.activeBranch;
  if (!branch) return session.context.branchIds.length ? "Sucursal" : null;
  return branch.name?.trim() || "Sucursal";
}

/** Hasta dos iniciales para mantener compacta la barra en pantallas estrechas. */
export function branchInitials(label: string): string {
  return label.trim().split(/\s+/).slice(0, 2).map((word) => Array.from(word)[0]).join("").toUpperCase();
}
