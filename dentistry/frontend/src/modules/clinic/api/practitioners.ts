import { api } from "@/infrastructure/http/api";

/** Profesional de la organización según `GET /practitioners` (HAG-93). */
export interface Practitioner {
  membershipId: string;
  displayName: string;
  roleName: string | null;
  branchIds: string[];
}

/** Sin `branchId`, devuelve los profesionales de todas las sucursales de la sesión. */
export async function listPractitioners(branchId?: string): Promise<Practitioner[]> {
  const suffix = branchId ? `?branchId=${encodeURIComponent(branchId)}` : "";
  const { data } = await api.get<Practitioner[]>(`/dentistry/practitioners${suffix}`);
  return Array.isArray(data) ? data : [];
}
