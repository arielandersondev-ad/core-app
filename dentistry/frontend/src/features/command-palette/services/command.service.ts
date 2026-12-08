import type {
  InterpretedCommand,
  ResolvePatientsCriteria,
  ResolvePatientsResult,
} from "@/features/command-palette/types/command";
import { requestJson } from "@/infrastructure/http/request-json";

export const COMMAND_ENDPOINTS = {
  interpret: "/api/dentistry/commands/interpret",
  resolvePatients: "/api/dentistry/patients/resolve",
} as const;

/** Convierte el texto de la paleta en `{ intent, slots, summary }`; no guarda nada. */
export function interpretCommand(text: string, signal?: AbortSignal): Promise<InterpretedCommand> {
  return requestJson(COMMAND_ENDPOINTS.interpret, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text }),
    signal,
  });
}

/** Candidatos (hasta 5) que coinciden con el nombre y/o el documento dictados. */
export function resolvePatients(criteria: ResolvePatientsCriteria, signal?: AbortSignal): Promise<ResolvePatientsResult> {
  const query = new URLSearchParams();
  if (criteria.name) query.set("name", criteria.name);
  if (criteria.documentNumber) query.set("documentNumber", criteria.documentNumber);
  return requestJson(`${COMMAND_ENDPOINTS.resolvePatients}?${query.toString()}`, { signal });
}
