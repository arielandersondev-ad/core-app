"use client";

import { useMutation } from "@tanstack/react-query";
import { interpretCommand, resolvePatients } from "@/features/command-palette/services/command.service";
import type { ResolvePatientsCriteria } from "@/features/command-palette/types/command";

/** Interpretación de una orden: es una acción puntual, no se cachea ni se reintenta. */
export function useInterpretCommand() {
  return useMutation({ mutationFn: (text: string) => interpretCommand(text), retry: false });
}

/** Búsqueda puntual de pacientes para continuar una orden pendiente. */
export function useResolvePatients() {
  return useMutation({ mutationFn: (criteria: ResolvePatientsCriteria) => resolvePatients(criteria), retry: false });
}
