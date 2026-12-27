import type { ClinicalEncounterTargetType } from "@/features/clinical-encounter/types/clinical-encounter";

export const stepLabels = {
  PLANNED: "Pendiente",
  IN_PROGRESS: "En curso",
  COMPLETED: "Completado",
  CANCELED: "Cancelado",
};

export type PlanStep = {
  id: string;
  quotationItemId: string;
  description: string;
  targetType: ClinicalEncounterTargetType;
  toothNumber: string | null;
  targetDescription: string | null;
  status: keyof typeof stepLabels;
};

export function planProgress(steps: PlanStep[]) {
  const active = steps.filter((step) => step.status !== "CANCELED");
  return {
    total: active.length,
    completed: active.filter((step) => step.status === "COMPLETED").length,
    plannedServices: new Set(active.map((step) => step.quotationItemId)).size,
  };
}
