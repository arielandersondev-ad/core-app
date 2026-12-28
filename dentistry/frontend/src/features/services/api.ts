import { fetchCurrentSession } from "@/infrastructure/auth/client-session";
import type { CurrentSession } from "@/infrastructure/auth/session";
import { assertSameSessionContext } from "@/infrastructure/auth/session-context";
import { requestJson } from "@/infrastructure/http/request-json";

export type DentalService = {
  id: string;
  name: string;
  code: string | null;
  category: string | null;
  description: string | null;
  durationMinutes: number | null;
  basePriceMinor: number | null;
  currency: string | null;
  isActive: boolean;
};

export const catalogKey = ["dental-services"] as const;
export const listServices = () => requestJson<DentalService[]>("/api/dentistry/services");

export async function save<T>(session: CurrentSession, path: string, body: unknown, method = "POST") {
  assertSameSessionContext(session, await fetchCurrentSession());
  return requestJson<T>("/api/dentistry/" + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}
