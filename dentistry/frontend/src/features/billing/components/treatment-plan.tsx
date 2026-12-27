"use client";

import { useId, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getQuotation, quoteKey, type Quotation } from "@/features/services/quotations";
import { FDI_PATTERN, targetOptions, targetTypeLabels } from "@/features/clinical-encounter/utils/procedures";
import { clinicalEncounterQueryKeys } from "@/features/clinical-encounter/api/query-options";
import { useAuthenticatedSession } from "@/infrastructure/auth/authenticated-session";
import { fetchCurrentSession } from "@/infrastructure/auth/client-session";
import { assertSameSessionContext } from "@/infrastructure/auth/session-context";
import { requestJson } from "@/infrastructure/http/request-json";
import { Button, Input, Select } from "@/shared/components/ui";
import { BILLING_ENDPOINTS } from "../api/endpoints";
import { billingQueryKeys } from "../api/query-options";
import type { Treatment } from "../types/billing";
import { planProgress, stepLabels, type PlanStep } from "../utils/treatment-plan";

type NewStep = Omit<PlanStep, "status">;
type Change = { add: NewStep } | { cancel: string };
type Item = Quotation["items"][number];

function StepForm({
  item,
  pending,
  submit,
  close,
}: {
  item: Item;
  pending: boolean;
  submit: (step: NewStep) => void;
  close: () => void;
}) {
  const prefix = useId();
  const [id] = useState(() => crypto.randomUUID());
  const [description, setDescription] = useState(item.serviceName);
  const [target, setTarget] = useState<PlanStep["targetType"]>("TOOTH");
  const [detail, setDetail] = useState("");
  const tooth = target === "TOOTH";
  const valid = tooth ? FDI_PATTERN.test(detail.trim()) : target === "WHOLE_MOUTH" || !!detail.trim();
  return (
    <form
      className="mt-3 grid gap-3 rounded-2xl bg-[var(--soft-fill)] p-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!valid || !description.trim() || pending) return;
        submit({
          id,
          quotationItemId: item.id,
          description: description.trim(),
          targetType: target,
          toothNumber: tooth ? detail.trim() : null,
          targetDescription: !tooth && target !== "WHOLE_MOUTH" ? detail.trim() : null,
        });
      }}
    >
      <Input
        id={prefix + "-description"}
        label="Procedimiento planificado"
        value={description}
        maxLength={500}
        required
        onChange={(event) => setDescription(event.target.value)}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <Select
          id={prefix + "-target"}
          label="Objetivo"
          options={targetOptions}
          value={target}
          onChange={(event) => {
            setTarget(event.target.value as PlanStep["targetType"]);
            setDetail("");
          }}
        />
        {target !== "WHOLE_MOUTH" && (
          <Input
            id={prefix + "-detail"}
            label={tooth ? "Pieza FDI" : "Descripción del objetivo"}
            value={detail}
            maxLength={tooth ? 2 : 150}
            placeholder={tooth ? "Ej. 16" : "Ej. Cuadrante superior derecho"}
            inputMode={tooth ? "numeric" : "text"}
            required
            onChange={(event) => setDetail(event.target.value)}
            error={tooth && detail && !valid ? "Indica una pieza FDI válida." : undefined}
          />
        )}
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" size="sm" onClick={close} disabled={pending}>
          Descartar
        </Button>
        <Button
          type="submit"
          variant="primary"
          size="sm"
          loading={pending}
          disabled={pending || !valid || !description.trim()}
        >
          Guardar paso
        </Button>
      </div>
    </form>
  );
}

export function TreatmentPlan({
  patientId,
  treatment,
  quotationId,
}: {
  patientId: string;
  treatment: Treatment;
  quotationId: string;
}) {
  const session = useAuthenticatedSession();
  const client = useQueryClient();
  const [editing, setEditing] = useState<string | null>(null);
  const [cancelId, setCancelId] = useState<string | null>(null);
  const editable =
    session.permissions.includes("dentistry:treatments:update") &&
    !["COMPLETED", "DECLINED", "CANCELED"].includes(treatment.status);
  const key = billingQueryKeys.plan(patientId, treatment.id);
  const url = BILLING_ENDPOINTS.treatment(patientId, treatment.id) + "/procedures";
  const quote = useQuery({
    queryKey: [...quoteKey, quotationId],
    queryFn: () => getQuotation(quotationId),
    gcTime: 0,
  });
  const plan = useQuery({ queryKey: key, queryFn: () => requestJson<PlanStep[]>(url), gcTime: 0 });
  const change = useMutation({
    mutationFn: async (action: Change) => {
      assertSameSessionContext(session, await fetchCurrentSession());
      return requestJson<PlanStep[]>(
        "add" in action ? url : url + "/" + encodeURIComponent(action.cancel) + "/cancel",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify("add" in action ? action.add : {}),
        },
      );
    },
    retry: false,
    onSuccess: (steps) => {
      client.setQueryData(key, steps);
      setEditing(null);
      setCancelId(null);
    },
    onError: () => setCancelId(null),
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: key }),
        client.invalidateQueries({ queryKey: clinicalEncounterQueryKeys.referenceData(patientId) }),
      ]),
  });
  if (quote.isError || plan.isError)
    return (
      <p role="alert" className="mt-3 text-sm text-danger">
        No se pudo cargar el plan clínico.{" "}
        <button
          type="button"
          className="underline"
          onClick={() => {
            void quote.refetch();
            void plan.refetch();
          }}
        >
          Reintentar
        </button>
      </p>
    );
  if (!quote.data || !plan.data)
    return (
      <p role="status" className="mt-3 text-sm text-muted">
        Cargando plan clínico…
      </p>
    );
  const steps = plan.data;
  const items = quote.data.items;
  const { completed, total, plannedServices } = planProgress(steps);
  return (
    <section className="mt-4 border-t border-border pt-4 text-sm" aria-label="Plan clínico">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-semibold">Plan clínico</h4>
        <span aria-live="polite">
          Pasos completados {completed}/{total} · Servicios con plan {plannedServices}/{items.length}
        </span>
      </div>
      {total > 0 && (
        <progress
          className="mt-2 h-2 w-full accent-primary"
          aria-label="Pasos clínicos completados"
          value={completed}
          max={total}
        />
      )}
      <p className="mt-2 text-xs text-muted">
        Puedes planificar varias piezas o sesiones por servicio sin cambiar el presupuesto.
        Para registrar un paso, elige este tratamiento en la atención y usa «Vínculo al plan».
      </p>
      <ul className="mt-3 divide-y divide-border">
        {items.map((item) => {
          const linked = steps.filter((step) => step.quotationItemId === item.id);
          return (
            <li key={item.id} className="py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0 break-words font-semibold">
                  {item.serviceName} <span className="text-xs font-normal text-muted">× {item.quantity}</span>
                </span>
                {editable && !editing && !cancelId && (
                  <Button
                    size="sm"
                    variant="outline"
                    aria-label={`Añadir paso a ${item.serviceName}`}
                    onClick={() => {
                      change.reset();
                      setEditing(item.id);
                    }}
                  >
                    Añadir paso
                  </Button>
                )}
              </div>
              {!linked.length && <p className="mt-1 text-xs text-muted">Sin pasos planificados</p>}
              {linked.map((step) => (
                <div
                  key={step.id}
                  className="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-surface-subtle px-3 py-2"
                >
                  <span className="min-w-0 flex-1 break-words">
                    {step.description} ·{" "}
                    {step.toothNumber
                      ? "Pieza " + step.toothNumber
                      : (step.targetDescription ?? targetTypeLabels[step.targetType])}
                  </span>
                  <span className="text-xs font-semibold">{stepLabels[step.status]}</span>
                  {editable &&
                    step.status === "PLANNED" &&
                    !editing &&
                    (!cancelId ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          change.reset();
                          setCancelId(step.id);
                        }}
                      >
                        Cancelar paso
                      </Button>
                    ) : (
                      cancelId === step.id && (
                        <div className="flex flex-wrap gap-2">
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={change.isPending}
                            onClick={() => setCancelId(null)}
                          >
                            Volver
                          </Button>
                          <Button
                            size="sm"
                            variant="primary"
                            disabled={change.isPending}
                            onClick={() => change.mutate({ cancel: step.id })}
                          >
                            Confirmar cancelación
                          </Button>
                        </div>
                      )
                    ))}
                </div>
              ))}
              {editable && editing === item.id && (
                <StepForm
                  item={item}
                  pending={change.isPending}
                  close={() => {
                    setEditing(null);
                    change.reset();
                  }}
                  submit={(add) => change.mutate({ add })}
                />
              )}
            </li>
          );
        })}
      </ul>
      {change.error && (
        <p role="alert" className="text-danger">
          {change.error.message}
        </p>
      )}
    </section>
  );
}
