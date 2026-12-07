import type { MemberRef } from "@/features/billing/types/billing";

/** Texto que se muestra cuando Core ya no tiene a quien registró el movimiento. */
export const UNKNOWN_MEMBER_LABEL = "Usuario no disponible";

/** Nombre del autor de un cobro o anulación, con respaldo si ya no existe. */
export function memberLabel(member: MemberRef | null | undefined): string {
  return member?.displayName?.trim() || UNKNOWN_MEMBER_LABEL;
}
