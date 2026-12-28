"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { catalogKey, listServices, type DentalService } from "@/features/services/api";
import { ServiceEditor } from "@/features/services/service-editor";
import { QuotationEditor, type Line } from "@/features/services/quotation-editor";
import { QuotationDetail } from "@/features/services/quotation-history";
import { QuotationConversion } from "@/features/services/quotation-conversion";
import { QuotationDownload } from "@/features/services/quotation-download";
import { getQuotation, listQuotes, quoteKey, quoteNumber, statuses } from "@/features/services/quotations";
import { Button, ResponsiveModal, Select, Input } from "@/shared/components/ui";
import { formatMinorCurrency } from "@/shared/utils/formatters";
import { CATALOG } from "../command-catalog";
import type { CommandOutcome } from "../registry";
import { slotText } from "../utils/command-flow";
import { matchingQuotes, matchingServices, quoteLines } from "../utils/service-matching";

type Props = {
  command: Extract<CommandOutcome, { kind: "services" }>;
  close: () => void;
};

function serviceLabel(service: DentalService) {
  const price =
    service.basePriceMinor == null || !service.currency
      ? "Sin precio"
      : formatMinorCurrency(service.basePriceMinor, service.currency);
  return [service.name, service.code, price, !service.isActive && "Inactivo"].filter(Boolean).join(" · ");
}

export default function ServiceCommand({ command, close }: Props) {
  const { intent, slots } = command;
  const priceMinor = typeof slots.priceMinor === "number" ? slots.priceMinor : undefined;
  const name = slotText(slots, "serviceName");
  if (intent === "service.create")
    return <ServiceEditor service={null} prefill={{ name, priceMinor }} close={close} />;
  if (intent === "quotation.find" || intent === "quotation.pdf" || intent === "quotation.convert")
    return <FindQuote command={command} close={close} />;
  return <CatalogCommand command={command} close={close} />;
}

function CatalogCommand({ command, close }: Props) {
  const { intent, slots, patient } = command;
  const catalog = useQuery({
    queryKey: catalogKey,
    queryFn: listServices,
    staleTime: 0,
    refetchOnMount: "always",
  });
  const [search, setSearch] = useState(slotText(slots, "serviceName") ?? "");
  const [choices, setChoices] = useState<Record<number, string>>({});
  const [editing, setEditing] = useState<DentalService>();
  const [lines, setLines] = useState<Line[]>();
  const [detail, setDetail] = useState("");
  const services = catalog.data ?? [];
  const matches = matchingServices(services, search);
  const eligible = services.filter((s) => s.isActive && s.basePriceMinor !== null && s.currency);
  const items = slots.items ?? [];
  const candidates = items.map((item) => matchingServices(eligible, item.name));
  const selected = candidates.map((options, index) =>
    choices[index] !== undefined
      ? eligible.find((s) => s.id === choices[index])
      : options.length === 1
        ? options[0]
        : undefined,
  );
  const prepared = quoteLines(items, selected);

  if (detail) return <QuotationDetail id={detail} close={close} />;
  if (editing)
    return (
      <ServiceEditor
        service={editing}
        close={close}
        prefill={{ priceMinor: typeof slots.priceMinor === "number" ? slots.priceMinor : undefined }}
      />
    );
  if (lines)
    return (
      <QuotationEditor
        services={services}
        close={close}
        saved={setDetail}
        prefill={{ lines, patient: patient ? { value: patient.id, label: patient.label } : null }}
      />
    );
  return (
    <ResponsiveModal open forceMode="modal" title={CATALOG[intent].title} onClose={close}>
      {catalog.isError ? (
        <p role="alert">No se pudo consultar el catálogo.</p>
      ) : catalog.isFetching || !catalog.data ? (
        <p role="status">Consultando catálogo…</p>
      ) : intent === "quotation.prepare" ? (
        <div className="space-y-4">
          <p className="text-sm text-muted">
            {patient?.label ?? "Sin paciente asignado"} · Revisa los servicios y las cantidades antes de continuar.
          </p>
          {items.length === 0 && <p>Podrás seleccionar los servicios en el editor.</p>}
          {items.map((item, index) => {
            const options = candidates[index];
            return (
              <div key={index}>
                <Select
                  id={"service-choice-" + index}
                  label={item.quantity + " × " + item.name}
                  value={selected[index]?.id ?? ""}
                  onChange={(event) => setChoices({ ...choices, [index]: event.target.value })}
                >
                  <option value="">
                    {options.length ? "Selecciona una coincidencia" : "Sin coincidencias. Elige un servicio"}
                  </option>
                  {[...options, ...eligible.filter((service) => !options.includes(service))].map((service) => (
                    <option key={service.id} value={service.id}>
                      {serviceLabel(service)}
                    </option>
                  ))}
                </Select>
              </div>
            );
          })}
          {prepared.error && (
            <p role="status" className="text-sm text-muted">
              {prepared.error}
            </p>
          )}
          <Button disabled={!prepared.lines} onClick={() => setLines(prepared.lines)}>
            Revisar cotización
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          <Input label="Nombre o código" value={search} onChange={(e) => setSearch(e.target.value)} />
          {!matches.length && <p>Sin coincidencias. Prueba otro nombre o código.</p>}
          {matches.map((service) => (
            <div
              key={service.id}
              className="flex flex-wrap items-center justify-between gap-2 border-t border-border py-3 text-sm"
            >
              <span>{serviceLabel(service)}</span>
              {intent === "service.edit" && (
                <Button variant="outline" onClick={() => setEditing(service)}>
                  Editar
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
    </ResponsiveModal>
  );
}

function FindQuote({ command, close }: Props) {
  const { intent, slots } = command;
  const [selected, setSelected] = useState("");
  const results = useQuery({ queryKey: quoteKey, queryFn: listQuotes, refetchOnMount: "always" });
  const convert = intent === "quotation.convert";
  const pdf = intent === "quotation.pdf";
  const detail = useQuery({
    queryKey: [...quoteKey, selected],
    queryFn: () => getQuotation(selected),
    enabled: convert && !!selected,
    gcTime: 0,
    refetchOnMount: "always",
  });
  if (selected && !convert) return <QuotationDetail id={selected} close={close} />;
  if (selected && !detail.isFetching && !detail.isError && detail.data?.status === "ISSUED")
    return <QuotationConversion quote={detail.data} back={close} />;
  const matches = matchingQuotes(results.data ?? [], slots);
  return (
    <ResponsiveModal open forceMode="modal" title={CATALOG[intent].title} onClose={close}>
      {results.isError || detail.isError ? (
        <p role="alert">No se pudieron consultar las cotizaciones.</p>
      ) : results.isFetching || detail.isFetching ? (
        <p role="status">Consultando cotizaciones…</p>
      ) : selected ? (
        <p role="alert">La cotización ya no está disponible para convertir.</p>
      ) : !matches.length ? (
        <p>No hay cotizaciones que coincidan con tu búsqueda.</p>
      ) : (
        matches.map((quote) => (
          <div
            key={quote.id}
            className="flex flex-wrap items-center justify-between gap-3 border-b border-border py-3 text-sm"
          >
            <div>
              <p className="font-medium">
                {quoteNumber(quote.number)} · {quote.title}
              </p>
              <p>
                {quote.patientName ?? "Sin paciente"} · {statuses[quote.status]} ·{" "}
                {formatMinorCurrency(quote.totalMinor, quote.currency)}
              </p>
            </div>
            {pdf ? (
              quote.number !== null ? (
                <QuotationDownload id={quote.id} number={quote.number} />
              ) : (
                <span>Sin PDF</span>
              )
            ) : convert && quote.status !== "ISSUED" ? (
              <span>Requiere una cotización emitida</span>
            ) : (
              <Button variant="outline" onClick={() => setSelected(quote.id)}>
                {convert ? "Revisar conversión" : "Ver cotización"}
              </Button>
            )}
          </div>
        ))
      )}
    </ResponsiveModal>
  );
}
