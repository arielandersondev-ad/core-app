"use client";

import { useDiscardChanges } from "@app/ui/confirm";
import { Icon } from "@app/ui/icons";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { QuotationPatient } from "./quotation-patient";
import { MAX_MINOR, minorToInputValue, parseAmountToMinor } from "@/features/billing/utils/money";
import { useAuthenticatedSession } from "@/infrastructure/auth/authenticated-session";
import { Button, Combobox, Input, ResponsiveModal } from "@/shared/components/ui";
import { isModuleEnabled } from "@/shared/plan/plan-access";
import { formatMinorCurrency } from "@/shared/utils/formatters";
import { useTimeZone } from "@/shared/time/use-time-zone";
import { todayIn } from "@/shared/time/zoned-time";
import { catalogKey, save, type DentalService } from "./api";
import { quoteKey, type Quotation, type Summary } from "./quotations";

type Props = {
  services: DentalService[];
  prefill?: { patient: { value: string; label: string } | null; lines: Line[] };
  source?: Quotation;
  duplicate?: boolean;
  close: () => void;
  saved: (id: string) => void;
};
export type Line = {
  serviceId: string;
  serviceName: string;
  quantity: string;
  price: string;
  basePriceMinor: number;
  currency: string;
};

function expiry(today: string) {
  const date = new Date(today + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + 30);
  return date.toISOString().slice(0, 10);
}

export function QuotationEditor({ services, source, duplicate, close, saved, prefill }: Props) {
  const session = useAuthenticatedSession();
  const client = useQueryClient();
  const zone = useTimeZone();
  const editing = source && !duplicate;
  const canOverride = session.permissions.includes("dentistry:quotations:override-price");
  const canChoosePatient =
    isModuleEnabled(session.plan, "patients") && session.permissions.includes("dentistry:patients:read");
  const [patient, setPatient] = useState(
    source?.patientId && source.patientName ? { value: source.patientId, label: source.patientName ?? "" } : prefill?.patient ?? null,
  );
  const [title, setTitle] = useState(source?.title ?? (prefill ? "Cotización de servicios" : ""));
  const [validUntil, setValidUntil] = useState(() =>
    editing ? (source.validUntilDate?.slice(0, 10) ?? "") : expiry(todayIn(zone)),
  );
  const [notes, setNotes] = useState(source?.notes ?? "");
  const [lines, setLines] = useState<Line[]>(
    () =>
      source?.items.map((item) => ({
        serviceId: item.serviceId,
        serviceName: item.serviceName,
        quantity: String(item.quantity),
        price: minorToInputValue(item.unitPriceMinor),
        basePriceMinor: item.basePriceMinor,
        currency: source.currency,
      })) ?? prefill?.lines ?? [],
  );
  const currency = lines[0]?.currency ?? "BOB";
  const available = services.filter(
    (s) =>
      s.isActive &&
      s.basePriceMinor !== null &&
      s.currency &&
      (!lines.length || s.currency === currency) &&
      !lines.some((line) => line.serviceId === s.id),
  );
  function add(id: string) {
    const service = available.find((row) => row.id === id);
    if (!service?.currency || service.basePriceMinor === null) return;
    setLines([
      ...lines,
      {
        serviceId: id,
        serviceName: service.name,
        basePriceMinor: service.basePriceMinor,
        price: minorToInputValue(service.basePriceMinor),
        quantity: "1",
        currency: service.currency,
      },
    ]);
  }
  function change(id: string, patch: Partial<Line>) {
    setLines((current) => current.map((line) => (line.serviceId === id ? { ...line, ...patch } : line)));
  }
  const rows = lines.map((line) => {
    const service = services.find((s) => s.id === line.serviceId);
    const price = parseAmountToMinor(line.price);
    const quantity = Number(line.quantity);
    const subtotal =
      price === null || !Number.isInteger(quantity) || quantity < 1 || quantity > 9999 ? null : price * quantity;
    const obsolete =
      !service?.isActive ||
      service.basePriceMinor !== line.basePriceMinor ||
      service.currency !== line.currency ||
      service.name !== line.serviceName ||
      (!canOverride && line.basePriceMinor !== price);
    return { line, price, quantity, subtotal, obsolete };
  });
  const total = rows.reduce((sum, row) => sum + (row.subtotal ?? 0), 0);
  const invalid = rows.some((row) => row.subtotal === null || row.obsolete) || total > MAX_MINOR;
  const mutation = useMutation({
    mutationFn: async () => {
      if (!title.trim()) throw new Error("Escribe un nombre para la cotización.");
      const body = {
        title,
        currency,
        patientId: patient?.value ?? null,
        validUntilDate: validUntil || null,
        notes,
        items: rows.map(({ line, price, quantity }) => ({
          serviceId: line.serviceId,
          quantity,
          unitPriceMinor: price,
          basePriceMinor: line.basePriceMinor,
        })),
        ...(editing && { rowVersion: source.rowVersion }),
      };
      return save<Summary>(
        session,
        editing ? "quotations/" + source.id : "quotations",
        body,
        editing ? "PATCH" : "POST",
      );
    },
    onError: () => client.invalidateQueries({ queryKey: catalogKey }),
    onSuccess: async (result) => {
      await client.invalidateQueries({ queryKey: quoteKey });
      saved(result.id);
    },
  });
  const current = JSON.stringify([patient, title, validUntil, notes, lines]);
  const [initial] = useState(current);
  const { requestClose, confirmation } = useDiscardChanges(current !== initial, mutation.isPending, close);
  return (
    <>
    <ResponsiveModal
      forceMode="modal"
      open
      maxWidth="max-w-3xl"
      title={editing ? "Editar borrador" : "Nueva cotización"}
      onClose={requestClose}
      footer={
        <>
          <Button variant="outline" onClick={requestClose} disabled={mutation.isPending}>
            Cancelar
          </Button>
          <Button
            form="quote-form"
            type="submit"
            disabled={invalid || !lines.length || mutation.isPending}
            loading={mutation.isPending}
          >
            Guardar borrador
          </Button>
        </>
      }
    >
      <form
        id="quote-form"
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!invalid && lines.length && !mutation.isPending) mutation.mutate();
        }}
      >
        <div className="grid gap-3 sm:grid-cols-[1fr_12rem]">
          <Input
            id="title"
            name="title"
            required
            maxLength={120}
            label="Nombre de la cotización"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Ej. Rehabilitación dental"
          />
          <Input
            id="validUntilDate"
            name="validUntilDate"
            type="date"
            label="Válida hasta"
            value={validUntil}
            onChange={(e) => setValidUntil(e.target.value)}
          />
        </div>
        {canChoosePatient && <QuotationPatient patient={patient} onChange={setPatient} />}
        <Combobox
          id="add-service"
          label="Agregar servicio"
          placeholder="Buscar por nombre o código"
          value=""
          disabled={lines.length >= 100}
          options={available.map((s) => ({
            value: s.id,
            label: s.name,
            description: s.code ?? undefined,
            badge: formatMinorCurrency(s.basePriceMinor, s.currency ?? "BOB"),
          }))}
          emptyMessage="Sin servicios disponibles para esta selección"
          onChange={add}
        />
        {rows.map(({ line, quantity, price, subtotal, obsolete }) => (
          <div
            key={line.serviceId}
            className="grid grid-cols-2 items-end gap-3 rounded-2xl bg-[var(--soft-fill)] p-3 md:grid-cols-[minmax(0,1fr)_5rem_7rem_7rem_auto]"
          >
            <div className="col-span-2 self-center wrap-anywhere text-sm font-medium md:col-span-1">
              {line.serviceName}
              {obsolete && <p className="text-danger">Quita y vuelve a elegir este servicio para actualizarlo.</p>}
            </div>
            <Input
              label="Cantidad"
              aria-label={"Cantidad de " + line.serviceName}
              id={"q-" + line.serviceId}
              type="number"
              min={1}
              max={9999}
              required
              error={!Number.isInteger(quantity) || quantity < 1 || quantity > 9999 ? "Usa un entero de 1 a 9999." : undefined}
              value={line.quantity}
              onChange={(e) => change(line.serviceId, { quantity: e.target.value })}
            />
            <Input
              label="Precio unitario"
              aria-label={"Precio de " + line.serviceName}
              id={"p-" + line.serviceId}
              readOnly={!canOverride}
              inputMode="decimal"
              error={price === null ? "Precio inválido. Usa hasta dos decimales." : undefined}
              value={line.price}
              onChange={(e) => change(line.serviceId, { price: e.target.value })}
            />
            <span className="self-center text-sm font-medium tabular-nums wrap-anywhere md:text-right">
              {subtotal === null ? "Inválido" : formatMinorCurrency(subtotal, currency)}
            </span>
            <Button
              variant="ghost"
              size="sm"
              type="button"
              title={"Quitar " + line.serviceName} aria-label={"Quitar " + line.serviceName}
              onClick={() => setLines(lines.filter((row) => row !== line))}
            >
              <Icon name="trash" />
            </Button>
          </div>
        ))}
        <p aria-live="polite" className="rounded-2xl bg-primary-subtle px-4 py-3 text-right font-display text-xl tracking-tight tabular-nums wrap-anywhere">
          Total {invalid ? "—" : formatMinorCurrency(total, currency)}
        </p>
        {invalid && (
          <p role="alert" className="text-danger">
            Revisa los servicios, las cantidades y los importes antes de guardar.
          </p>
        )}
        <Input
          id="notes"
          name="notes"
          label="Observaciones"
          maxLength={2000}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
        {mutation.error && (
          <p role="alert" className="text-danger">
            {mutation.error.message}
          </p>
        )}
      </form>
    </ResponsiveModal>
    {confirmation}
    </>
  );
}
