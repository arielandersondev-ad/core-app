"use client";

import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Icon } from "@app/ui/icons";
import { BILLING_ENDPOINTS } from "@/features/billing/api/endpoints";
import { billingQueryKeys } from "@/features/billing/api/query-options";
import { TreatmentModal } from "@/features/billing/components/treatment-modal";
import { billingApi } from "@/features/billing/services/billing.http";
import type { Treatment } from "@/features/billing/types/billing";
import { treatmentStatusLabels } from "@/features/billing/utils/forms";
import { minorToInputValue } from "@/features/billing/utils/money";
import { planProgress, stepLabels, type PlanStep } from "@/features/billing/utils/treatment-plan";
import { requestJson } from "@/infrastructure/http/request-json";
import { Button, Input, ResponsiveModal } from "@/shared/components/ui";
import { formatMinorCurrency } from "@/shared/utils/formatters";
import { CATALOG } from "../command-catalog";
import type { CommandOutcome } from "../registry";
import { slotText } from "../utils/command-flow";
import { normalizeForMatch } from "../utils/command-matching";

type Props = {
  command: Extract<CommandOutcome, { kind: "treatment" }>;
  close: () => void;
};

export default function TreatmentCommand({ command, close }: Props) {
  const { patient, intent, slots } = command;
  const title = slotText(slots, "treatmentName") ?? "";
  if (intent === "treatment.create") {
    const budget = typeof slots.amountMinor === "number" ? minorToInputValue(slots.amountMinor) : "";
    return (
      <TreatmentModal
        patientId={patient.id}
        prefill={{ title, budget, patientLabel: patient.label }}
        onClose={close}
        onCreated={close}
      />
    );
  }
  return <TreatmentList command={command} close={close} />;
}

function TreatmentList({ command, close }: Props) {
  const { patient, intent, slots } = command;
  const [filter, setFilter] = useState(slotText(slots, "treatmentName") ?? "");
  const [selected, setSelected] = useState("");
  const results = useInfiniteQuery({
    queryKey: [...billingQueryKeys.treatments(patient.id), "assistant"],
    initialPageParam: 1,
    queryFn: ({ pageParam }) => billingApi.listTreatments(patient.id, 50, pageParam),
    getNextPageParam: ({ pagination }) =>
      pagination.page < pagination.totalPages ? pagination.page + 1 : undefined,
    refetchOnMount: "always",
    gcTime: 0,
  });
  const matches =
    results.data?.pages
      .flatMap((page) => page.items)
      .filter((row) => normalizeForMatch(row.title ?? "").includes(normalizeForMatch(filter))) ?? [];
  const plan = intent === "treatment.progress" || intent === "treatment.pending";
  const balance = intent === "treatment.balance";
  const info = CATALOG[intent];
  return (
    <ResponsiveModal
      open
      forceMode="modal"
      title={info.title}
      eyebrow={patient.label}
      icon={<Icon name={info.icon} />}
      onClose={close}
    >
      <div className="space-y-3 text-sm">
        <Input
          label="Buscar tratamiento"
          type="search"
          value={filter}
          onChange={(event) => {
            setFilter(event.target.value);
            setSelected("");
          }}
        />
        {results.isError ? (
          <p role="alert">
            No se pudieron consultar los tratamientos.{" "}
            <button type="button" className="underline" onClick={() => void results.refetch()}>
              Reintentar
            </button>
          </p>
        ) : results.isPending ? (
          <p role="status">Consultando tratamientos…</p>
        ) : !matches.length ? (
          <p role="status">
            {results.hasNextPage
              ? "Sin coincidencias en los resultados cargados."
              : filter
                ? "No se encontraron tratamientos con ese nombre."
                : "Este paciente no tiene tratamientos registrados."}
          </p>
        ) : (
          matches.map((row) => {
            const amount = balance ? row.balanceMinor : row.agreedPriceMinor;
            const expanded = selected === row.id || matches.length === 1;
            return (
              <article key={row.id} className="space-y-3 rounded-2xl border border-border p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-medium wrap-anywhere">{row.title || "Tratamiento sin título"}</h3>
                  <span className="rounded-full bg-[var(--soft-fill)] px-3 py-1 text-xs">
                    {treatmentStatusLabels[row.status]}
                  </span>
                </div>
                {(balance || intent === "treatment.budget") && (
                  <p className="flex flex-wrap justify-between gap-2">
                    <span>{balance ? "Saldo" : "Presupuesto"}</span>
                    <strong className="tabular-nums">
                      {amount == null || !row.currency
                        ? "Sin presupuesto definido"
                        : formatMinorCurrency(amount, row.currency)}
                    </strong>
                  </p>
                )}
                {plan && (
                  <>
                    {matches.length > 1 && (
                      <Button
                        variant="outline"
                        size="sm"
                        aria-expanded={expanded}
                        onClick={() => setSelected(expanded ? "" : row.id)}
                      >
                        {expanded ? "Ocultar pasos" : "Ver pasos"}
                      </Button>
                    )}
                    {expanded && (
                      <Progress
                        patientId={patient.id}
                        treatment={row}
                        pendingOnly={intent === "treatment.pending"}
                      />
                    )}
                  </>
                )}
              </article>
            );
          })
        )}
        {results.hasNextPage && (
          <Button variant="outline" disabled={results.isFetching} onClick={() => void results.fetchNextPage()}>
            Cargar más tratamientos
          </Button>
        )}
      </div>
    </ResponsiveModal>
  );
}

function Progress({
  patientId,
  treatment,
  pendingOnly,
}: {
  patientId: string;
  treatment: Treatment;
  pendingOnly: boolean;
}) {
  const plan = useQuery({
    queryKey: billingQueryKeys.plan(patientId, treatment.id),
    queryFn: () => requestJson<PlanStep[]>(BILLING_ENDPOINTS.treatment(patientId, treatment.id) + "/procedures"),
    gcTime: 0,
    refetchOnMount: "always",
  });
  if (plan.isError) return <p role="alert">No se pudieron consultar los pasos.</p>;
  if (plan.isPending) return <p role="status">Consultando pasos…</p>;
  const { completed, total } = planProgress(plan.data);
  if (!total) return <p className="text-muted">Sin pasos planificados.</p>;
  const visible = plan.data.filter(
    (step) => step.status !== "CANCELED" && (!pendingOnly || step.status !== "COMPLETED"),
  );
  return (
    <>
      <p>
        {completed} de {total} pasos completados
      </p>
      <progress
        aria-label="Avance del tratamiento"
        className="h-2 w-full accent-primary"
        value={completed}
        max={total}
      />
      {!visible.length && <p>No hay pasos pendientes.</p>}
      <ul className="divide-y divide-border">
        {visible.map((step) => (
          <li className="flex flex-wrap justify-between gap-2 py-2" key={step.id}>
            <span className="wrap-anywhere">
              {step.description}
              {step.toothNumber
                ? " · Pieza " + step.toothNumber
                : step.targetDescription
                  ? " · " + step.targetDescription
                  : ""}
            </span>
            <span className="text-muted">{stepLabels[step.status]}</span>
          </li>
        ))}
      </ul>
    </>
  );
}
