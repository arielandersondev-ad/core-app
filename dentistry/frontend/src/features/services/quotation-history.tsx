"use client";

import { Skeleton } from "@app/ui/skeleton";
import { Icon } from "@app/ui/icons";
import Link from "next/link";
import { isModuleEnabled } from "@/shared/plan/plan-access";
import { QuotationConversion } from "./quotation-conversion";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuthenticatedSession } from "@/infrastructure/auth/authenticated-session";
import { DynamicTable } from "@/shared/components/data-table";
import { Button, ResponsiveModal, Select, StatusMessage } from "@/shared/components/ui";
import { useTimeZone } from "@/shared/time/use-time-zone";
import { formatInZone } from "@/shared/time/zoned-time";
import { formatMinorCurrency } from "@/shared/utils/formatters";
import { QuotationDownload } from "./quotation-download";
import { save } from "./api";
import { getQuotation, listQuotes, quoteKey, quoteNumber, statuses, type Quotation } from "./quotations";

export function QuotationHistory({ open }: { open: (id: string) => void }) {
  const [filter, setFilter] = useState("");
  const zone = useTimeZone();
  const result = useQuery({ queryKey: quoteKey, queryFn: listQuotes });
  if (result.isPending) return <Skeleton layout="table" message="Cargando cotizaciones…" />;
  if (result.isError) return <StatusMessage variant="error" message="No se pudieron cargar las cotizaciones." />;
  const data = result.data
    .filter((q) => !filter || q.status === filter)
    .map((q) => ({ ...q, reference: quoteNumber(q.number), state: statuses[q.status] }));
  return (
    <>
      <div className="mb-4 max-w-xs">
        <Select
          label="Estado"
          id="quote-status"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
        >
          <option value="">Todos</option>
          {Object.entries(statuses).map(([key, value]) => (
            <option value={key} key={key}>
              {value}
            </option>
          ))}
        </Select>
      </div>
      <DynamicTable
        filterKey={filter}
        filterCount={filter ? 1 : 0}
        onClearFilters={() => setFilter("")}
        data={data}
        emptyMessage="No se encontraron cotizaciones"
        actionsMode="buttons"
        columns={[
          { key: "reference", label: "Número", hideOnMobile: true },
          {
            key: "title",
            label: "Cotización",
            sortable: true,
            render: (_, row) => (
              <div>
                {row.title}
                <p className="text-xs text-muted">
                  {row.patientName ?? (row.status === "CONVERTED" ? "Asignado al convertir" : "Sin paciente")}
                </p>
              </div>
            ),
          },
          { key: "patientName", label: "Paciente", defaultVisible: false },
          {
            key: "createdAt",
            label: "Creación",
            sortable: true,
            hideOnMobile: true,
            render: (_, row) => formatInZone(row.createdAt, zone, { dateStyle: "short" }),
          },
          {
            key: "totalMinor",
            label: "Total",
            sortable: true,
            render: (_, row) => formatMinorCurrency(row.totalMinor, row.currency),
          },
          { key: "state", label: "Estado" },
        ]}
        actions={[{ label: "Ver", compact: { name: "eye", label: row => "Ver cotización " + row.reference }, onClick: (row) => open(row.id) }]}
      />
    </>
  );
}

const actions = { issue: "Emitir", cancel: "Anular", reject: "Marcar como rechazada" };
type Action = keyof typeof actions;
type Props = { id: string; close: () => void; edit?: (source: Quotation, duplicate: boolean) => void };

export function QuotationDetail({ id, close, edit }: Props) {
  const session = useAuthenticatedSession();
  const can = (action: string) => session.permissions.includes("dentistry:quotations:" + action);
  const [converting, setConverting] = useState<Quotation>();
  const patientsEnabled =
    isModuleEnabled(session.plan, "patients") && session.permissions.includes("dentistry:patients:read");
  const treatmentsEnabled = patientsEnabled && isModuleEnabled(session.plan, "treatments");
  const mayConvert =
    treatmentsEnabled && can("convert") && session.permissions.includes("dentistry:treatments:create");
  const [pending, setConfirm] = useState<{ action: Action; rowVersion: number }>();
  const zone = useTimeZone();
  const client = useQueryClient();
  const result = useQuery({ queryKey: [...quoteKey, id], queryFn: () => getQuotation(id), gcTime: 0 });
  const quote = result.data;
  const confirm = pending?.rowVersion === quote?.rowVersion ? pending?.action : undefined;
  const transition = useMutation({
    mutationFn: ({ action, rowVersion }: { action: Action; rowVersion: number }) =>
      save(session, "quotations/" + id + "/" + action, { rowVersion }),
    onSettled: async () => {
      setConfirm(undefined);
      await client.invalidateQueries({ queryKey: quoteKey });
    },
  });
  const draft = quote?.status === "DRAFT";
  const issued = quote?.status === "ISSUED";
  const busy = transition.isPending || result.isFetching;
  if (converting) return <QuotationConversion quote={converting} back={() => setConverting(undefined)} />;
  return (
    <ResponsiveModal
      forceMode="modal"
      open
      title={quote?.title ?? "Cotización"}
      maxWidth="max-w-2xl"
      onClose={() => {
        if (!transition.isPending) close();
      }}
      footer={
        quote &&
        !result.isError && (
          <div className="flex flex-wrap justify-end gap-2">
            {confirm ? (
              <>
                <Button disabled={busy} variant="outline" onClick={() => setConfirm(undefined)}>
                  Volver
                </Button>
                <Button
                  disabled={busy}
                  loading={transition.isPending}
                  variant={confirm === "issue" ? "primary" : "danger"}
                  onClick={() => transition.mutate({ action: confirm, rowVersion: quote.rowVersion })}
                >
                  Confirmar
                </Button>
              </>
            ) : (
              <>
                {quote.number !== null && <QuotationDownload id={quote.id} number={quote.number} />}
                {edit && issued && mayConvert && (
                  <Button disabled={busy} onClick={() => setConverting(quote)} leftIcon={<Icon name="notes" />}>
                    Crear tratamiento
                  </Button>
                )}
                {edit && can("create") && (
                  <Button variant="outline" onClick={() => edit(quote, true)} leftIcon={<Icon name="copy" />}>
                    Duplicar
                  </Button>
                )}
                {edit && draft && can("update") && (
                  <>
                    <Button variant="outline" onClick={() => edit(quote, false)} leftIcon={<Icon name="edit" />}>
                      Editar
                    </Button>
                    <Button
                      disabled={busy}
                      onClick={() => setConfirm({ action: "issue", rowVersion: quote.rowVersion })}
                    >
                      Emitir
                    </Button>
                  </>
                )}
              </>
            )}
          </div>
        )
      }
    >
      {result.isPending ? (
        <Skeleton layout="card" message="Cargando detalle…" />
      ) : result.isError ? (
        <StatusMessage variant="error" message="No se pudo abrir la cotización." />
      ) : (
        quote && (
          <div className="space-y-4 text-sm">
            <div className="flex flex-wrap justify-between gap-2">
              <strong>
                {quoteNumber(quote.number)} · {statuses[quote.status]}
              </strong>
              <span>
                {quote.patientName ?? (quote.status === "CONVERTED" ? "Asignado al convertir" : "Sin paciente")}
              </span>
            </div>
            <div className="flex flex-wrap justify-between gap-2 text-muted">
              {quote.issuedAt && (
                <span>Emisión {formatInZone(quote.issuedAt, zone, { dateStyle: "medium" })}</span>
              )}
              {quote.validUntilDate && (
                <span>Válida hasta {quote.validUntilDate.slice(0, 10).split("-").reverse().join("/")}</span>
              )}
            </div>
            <ul>
              {quote.items.map((item) => (
                <li key={item.serviceId} className="flex justify-between gap-3 border-b border-border py-3">
                  <div className="min-w-0 break-words">
                    {item.serviceName}
                    <div className="text-muted">
                      {item.quantity} × {formatMinorCurrency(item.unitPriceMinor, quote.currency)}
                    </div>
                  </div>
                  <span className="shrink-0">
                    {formatMinorCurrency(item.quantity * item.unitPriceMinor, quote.currency)}
                  </span>
                </li>
              ))}
            </ul>
            <p className="rounded-2xl bg-primary-subtle px-4 py-3 text-right font-display text-xl tracking-tight tabular-nums wrap-anywhere">
              Total {formatMinorCurrency(quote.totalMinor, quote.currency)}
            </p>
            {edit &&
              quote.status === "CONVERTED" &&
              quote.patientId &&
              treatmentsEnabled &&
              session.permissions.includes("dentistry:treatments:read") && (
                <Link
                  className="block font-medium text-primary hover:underline"
                  href={`/patients/${quote.patientId}/account`}
                >
                  <Icon name="wallet" /> Ver cuenta del paciente
                </Link>
              )}
            {quote.notes && <p className="break-words">{quote.notes}</p>}
            {confirm ? (
              <p role="alert" className="font-medium">
                ¿{actions[confirm]} esta cotización? Esta acción es definitiva.
              </p>
            ) : (
              edit &&
              can("cancel") &&
              (draft || issued) && (
                <details>
                  <summary className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border border-border px-4">
                    <Icon name="more" /> Más acciones
                  </summary>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setConfirm({ action: "cancel", rowVersion: quote.rowVersion })}
                    >
                      <Icon name="cancel" /> Anular
                    </Button>
                    {issued && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setConfirm({ action: "reject", rowVersion: quote.rowVersion })}
                      >
                        Marcar como rechazada
                      </Button>
                    )}
                  </div>
                </details>
              )
            )}
          </div>
        )
      )}
      {transition.error && (
        <p role="alert" className="text-danger">
          {transition.error.message}
        </p>
      )}
    </ResponsiveModal>
  );
}
