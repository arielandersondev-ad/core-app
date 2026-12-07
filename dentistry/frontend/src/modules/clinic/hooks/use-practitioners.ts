"use client";

import { useCallback, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { listPractitioners, type Practitioner } from "../api/practitioners";

export const practitionerQueryKeys = {
  all: ["practitioners"] as const,
  list: (branchId?: string) => ["practitioners", branchId ?? "all"] as const,
};

export function usePractitioners(
  branchId?: string,
  options: { enabled?: boolean } = {},
) {
  return useQuery<Practitioner[]>({
    queryKey: practitionerQueryKeys.list(branchId),
    queryFn: () => listPractitioners(branchId),
    enabled: options.enabled ?? true,
    // El directorio cambia poco (altas de personal desde Core).
    staleTime: 5 * 60 * 1000,
  });
}

export type PractitionerDisplay = { name: string; color: string };

const PRACTITIONER_COLORS = ["#3d7a46", "#6366f1", "#0ea5e9", "#d97706", "#db2777", "#0d9488"];

/** Color estable por membresía, para distinguir profesionales en la agenda. */
export function practitionerColor(membershipId: string): string {
  let hash = 0;
  for (const char of membershipId) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return PRACTITIONER_COLORS[hash % PRACTITIONER_COLORS.length];
}

/** Traduce `practitionerMembershipId` al nombre real del directorio. */
export function usePractitionerLookup() {
  const { data } = usePractitioners();
  const byId = useMemo(
    () => new Map((data ?? []).map((practitioner) => [practitioner.membershipId, practitioner])),
    [data],
  );
  return useCallback(
    (membershipId?: string | null): PractitionerDisplay | null => {
      if (!membershipId) return null;
      const practitioner = byId.get(membershipId);
      return {
        // Fuera del directorio (baja o sin rol clínico) se conserva la asignación.
        name: practitioner?.displayName ?? "Profesional asignado",
        color: practitionerColor(membershipId),
      };
    },
    [byId],
  );
}
