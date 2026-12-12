import "server-only";

import { DEV_PERSONAS, type DevPersona } from "../types/personas";

export function decodePersonaFromToken(token: string | null): DevPersona | null {
  if (!token) return null;
  try {
    const parts = token.split(".");
    if (parts.length < 2) return null;
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf-8"));
    const membershipId = payload.membershipId;
    for (const persona of Object.values(DEV_PERSONAS)) {
      if (persona.membershipId === membershipId) {
        return persona;
      }
    }
  } catch {
    return null;
  }
  return null;
}
