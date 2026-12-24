"use client";

import type { UseQueryResult } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import type { ClinicalEncounter } from "@/features/clinical-encounter/types/clinical-encounter";
import { ProcedureTags } from "@/features/clinical-encounter/components/procedure-classification";
import { QuickProcedureModal } from "@/features/clinical-encounter/components/modals/quick-procedure-modal";
import { formatDateTimeShort } from "@/features/clinical-encounter/utils/dates";
import { Button } from "@/shared/components/ui";
import { useTimeZoneResolver } from "@/shared/time/use-time-zone";

type ToothProceduresProps = {
  patientId: string;
  toothNumber: string;
  canRegister: boolean;
  history: UseQueryResult<ClinicalEncounter[]>;
  selected?: ClinicalEncounter;
  onView: (id: string) => void;
};

export function ToothProcedures({ patientId, toothNumber, canRegister, history, selected, onView }: ToothProceduresProps) {
  const [page, setPage] = useState(1);
  const [registering, setRegistering] = useState(false);
  const [registeredId, setRegisteredId] = useState<string | null>(null);
  const timeZoneOf = useTimeZoneResolver();
  const encounters = selected ? [selected] : history.data ?? [];
  const totalPages = Math.ceil(encounters.length / 5);
  const currentPage = Math.min(page, totalPages || 1);
  const start = (currentPage - 1) * 5;

  return (
    <section className="space-y-3 border-t border-border pt-4 text-sm" aria-label="Procedimientos por pieza">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">Historial de procedimientos · Pieza {toothNumber}</h3>
        {canRegister && (
          <Button variant="outline" onClick={() => {
            setRegisteredId(null);
            setRegistering(true);
          }}>Registrar procedimiento</Button>
        )}
      </div>
      {registering && canRegister && (
        <QuickProcedureModal
          patientId={patientId}
          initialToothNumber={toothNumber}
          onClose={() => setRegistering(false)}
          onRegistered={(encounter) => {
            setRegistering(false);
            setRegisteredId(encounter.id);
            setPage(1);
          }}
        />
      )}
      {registeredId && (
        <p role="status" className="text-success">
          Procedimiento registrado.{" "}
          <Link className="underline" href={`/patients/${encodeURIComponent(patientId)}/clinical-encounters/${encodeURIComponent(registeredId)}`}>
            Ver atención rápida
          </Link>
        </p>
      )}
      {history.isPending && <p role="status">Cargando procedimientos…</p>}
      {history.isError && (
        <div role="alert">
          No se pudieron cargar los procedimientos.{" "}
          <button type="button" className="underline" onClick={() => void history.refetch()}>Reintentar</button>
        </div>
      )}
      {history.data?.length === 0 && <p>Sin procedimientos registrados en esta pieza.</p>}
      {encounters.slice(start, start + 5).map((encounter) => (
        <article key={encounter.id} className="space-y-1 rounded-lg border border-border p-3 [overflow-wrap:anywhere]">
          <div className="flex flex-wrap justify-between gap-1">
            {encounter.status === "COMPLETED" && encounter.procedures.some((row) =>
              row.toothNumber === toothNumber && row.status === "RECORDED"
            ) ? <button type="button" className="text-primary underline" onClick={() => onView(selected ? "" : encounter.id)}>
              {formatDateTimeShort(encounter.startedAt, timeZoneOf(encounter.branchId))}
            </button> : <time dateTime={encounter.startedAt}>
              {formatDateTimeShort(encounter.startedAt, timeZoneOf(encounter.branchId))}
            </time>}
            <Link className="text-primary underline" href={`/patients/${encodeURIComponent(patientId)}/clinical-encounters/${encodeURIComponent(encounter.id)}`}>
              Ver atención
            </Link>
          </div>
          <p className="text-xs text-muted">{encounter.practitionerName || "Profesional sin asignar"}</p>
          {encounter.status === "VOIDED" && <p className="font-medium">Atención anulada</p>}
          {encounter.status === "IN_PROGRESS" && <p>Atención en curso</p>}
          <ul className="list-disc pl-4">
            {encounter.procedures.filter((procedure) =>
              procedure.targetType === "TOOTH" && procedure.toothNumber === toothNumber
            ).map((procedure) => (
              <li key={procedure.id}>
                {procedure.description}
                <ProcedureTags value={procedure} />
                {procedure.status === "VOIDED" && <strong> · Anulado</strong>}
              </li>
            ))}
          </ul>
        </article>
      ))}
      {totalPages > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button type="button" className="min-h-11 disabled:opacity-50" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>Anterior</button>
          <span>{currentPage} de {totalPages}</span>
          <button type="button" className="min-h-11 disabled:opacity-50" disabled={currentPage >= totalPages} onClick={() => setPage(currentPage + 1)}>Siguiente</button>
        </div>
      )}
    </section>
  );
}
