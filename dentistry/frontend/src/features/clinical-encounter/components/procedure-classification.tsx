"use client";

import { useState } from "react";
import type { ProcedureClassification, ServiceOption } from "../types/clinical-encounter";
import { commonSurfaces, faceLabels } from "../utils/procedures";

const findings: Record<string, string> = { CARIES: "Caries observada", FOLLOW_UP: "Caries en seguimiento" };
const interventions: Record<string, string> = {
  SEALANT: "Sellante", RESTORATION: "Restauración", EXTRACTION: "Extracción",
  ENDODONTICS: "Endodoncia", CROWN: "Corona", IMPLANT: "Implante",
  CLEANING: "Limpieza", EVALUATION: "Evaluación", OTHER: "Otro",
};

export function ProcedureTags({ value }: { value: ProcedureClassification }) {
  if (!value.finding && !value.intervention && !value.surfaces?.length) return null;
  return <div className="my-1 flex flex-wrap items-center gap-1 text-xs">
    {value.finding && <span className="rounded-md bg-sky-400/25 px-2 py-1">Hallazgo · {findings[value.finding]}</span>}
    {value.intervention && <span className="rounded-md bg-gray-700/25 px-2 py-1 dark:bg-gray-400/25">Procedimiento · {interventions[value.intervention]}</span>}
    {value.surfaces?.map((face) => faceLabels[face]).join(", ")}
  </div>;
}

type Props = {
  toothNumber: string;
  services?: ServiceOption[];
  value: ProcedureClassification;
  onChange: (value: ProcedureClassification) => void;
};

export function ClassificationFields({ toothNumber, services = [], value, onChange }: Props) {
  const [field, setField] = useState<"finding" | "intervention">("intervention");
  const faces = commonSurfaces(toothNumber);
  const selected = value.surfaces ?? [];
  const options = field === "finding" ? findings : interventions;
  const control = "min-h-11 w-full rounded-lg border border-border bg-background px-2";
  return <div className="grid min-w-0 gap-3 text-sm">
    {services.length > 0 && <label className="grid gap-1">Servicio
      <select className={control} value={value.serviceId ?? ""} onChange={(event) => {
        const service = services.find((item) => item.id === event.target.value);
        const suggested = service?.defaultIntervention;
        onChange({ ...value, serviceId: service?.id, intervention: suggested && Object.hasOwn(interventions, suggested) ? suggested : undefined });
        setField("intervention");
      }}>
        <option value="">Sin servicio</option>
        {services.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
      </select>
    </label>}
    <div className="grid grid-cols-2 gap-1" role="group" aria-label="Clasificación">
      {(["finding", "intervention"] as const).map((key) => (
        <button key={key} type="button" className="min-h-11 rounded-lg border border-border aria-pressed:border-primary aria-pressed:bg-primary/15"
          aria-pressed={field === key} onClick={() => setField(key)}>
          {key === "finding" ? "Hallazgo" : "Procedimiento"}
        </button>
      ))}
    </div>
    <label className="grid gap-1">{field === "finding" ? "Qué se encontró" : "Qué se realizó"}
      <select className={control} value={value[field] ?? ""} onChange={(event) => onChange({ ...value, [field]: event.target.value || undefined })}>
        <option value="">Sin especificar</option>
        {Object.entries(options).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
      </select>
    </label>
    {faces.length > 0 && <fieldset>
      <legend className="mb-1">Superficies comunes a las piezas seleccionadas (opcional)</legend>
      <div className="flex flex-wrap gap-1">
        {faces.map((face) => <button key={face} type="button" aria-pressed={selected.includes(face)}
          className="min-h-11 rounded-lg border border-border px-2 aria-pressed:border-primary aria-pressed:bg-primary/15"
          onClick={() => onChange({ ...value, surfaces: selected.includes(face) ? selected.filter((item) => item !== face) : [...selected, face] })}>
          {faceLabels[face]}
        </button>)}
      </div>
    </fieldset>}
    <ProcedureTags value={value} />
  </div>;
}
