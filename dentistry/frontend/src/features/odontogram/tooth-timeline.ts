import type { ClinicalEncounter } from "@/features/clinical-encounter/types/clinical-encounter";
import { civilDateIn } from "@/shared/time/zoned-time";
import { findings, interventions } from "./classification";
import type { Mark, Revision } from "./types";

export function toothTimeline(encounters: ClinicalEncounter[], tooth: string) {
  return encounters.flatMap((encounter) => {
    if (encounter.status !== "COMPLETED") return [];
    const procedures = encounter.procedures.filter((procedure) =>
      procedure.status === "RECORDED" && procedure.targetType === "TOOTH" && procedure.toothNumber === tooth
    );
    if (!procedures.length) return [];
    return [{ ...encounter, procedures }];
  });
}

export function encounterMarks(
  timeline: ClinicalEncounter[],
  timeZoneOf: (branchId: string) => string,
  revision?: Revision,
) {
  const marks: Record<string, Mark> = {};
  // El listado llega del más reciente al más antiguo. Cada campo evoluciona por separado.
  for (const encounter of [...timeline].reverse()) {
    if (revision) {
      const date = civilDateIn(encounter.startedAt, timeZoneOf(encounter.branchId));
      const cutoff = revision.clinicalDate.slice(0, 10);
      if (date < cutoff || (date === cutoff && Date.parse(encounter.completedAt ?? encounter.startedAt) <= Date.parse(revision.recordedAt))) continue;
    }
    for (const row of encounter.procedures) {
      const finding = row.finding && Object.hasOwn(findings, row.finding) ? row.finding as Mark["finding"] : "";
      const intervention = row.intervention && Object.hasOwn(interventions, row.intervention) ? row.intervention as Mark["intervention"] : "";
      if (!finding && !intervention) continue;
      for (const surface of row.surfaces ?? []) {
        const key = row.toothNumber + "/" + surface;
        marks[key] = {
          finding: finding || marks[key]?.finding || "",
          intervention: intervention || marks[key]?.intervention || "",
        };
      }
    }
  }
  return marks;
}
