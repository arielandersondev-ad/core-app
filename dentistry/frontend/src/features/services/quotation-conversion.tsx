"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { billingQueryKeys } from "@/features/billing/api/query-options";
import { useAuthenticatedSession } from "@/infrastructure/auth/authenticated-session";
import { Button, Input, ResponsiveModal, type ComboboxOption } from "@/shared/components/ui";
import { formatMinorCurrency } from "@/shared/utils/formatters";
import { save } from "./api";
import { QuotationPatient } from "./quotation-patient";
import { quoteKey, quoteNumber, type Quotation } from "./quotations";

export function QuotationConversion({ quote, back }: { quote: Quotation; back: () => void }) {
  const session = useAuthenticatedSession();
  const client = useQueryClient();
  const [patient, setPatient] = useState<ComboboxOption | null>(null);
  const patientId = quote.patientId ?? patient?.value;
  const convert = useMutation({
    mutationFn: async (form: FormData) => {
      const title = String(form.get("title")).trim();
      if (!patientId || !title) throw new Error("Selecciona al paciente e indica el nombre del tratamiento.");
      return save<{ id: string; patientId: string }>(session, "quotations/" + quote.id + "/convert", {
        rowVersion: quote.rowVersion,
        patientId,
        title,
        estimatedSessions: form.get("sessions") ? Number(form.get("sessions")) : null,
      });
    },
    onSuccess: async (result) => {
      await Promise.all([
        client.invalidateQueries({ queryKey: quoteKey }),
        client.invalidateQueries({ queryKey: billingQueryKeys.all(result.patientId) }),
      ]);
      back();
    },
  });
  return (
    <ResponsiveModal
      open
      forceMode="modal"
      title="Crear tratamiento"
      eyebrow={quoteNumber(quote.number)}
      onClose={() => {
        if (!convert.isPending) back();
      }}
      footer={
        <>
          <Button variant="outline" disabled={convert.isPending} onClick={back}>
            Volver
          </Button>
          <Button
            form="convert-quote"
            type="submit"
            loading={convert.isPending}
            disabled={!patientId || convert.isPending}
          >
            Confirmar tratamiento
          </Button>
        </>
      }
    >
      <form
        id="convert-quote"
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (!convert.isPending) convert.mutate(new FormData(event.currentTarget));
        }}
      >
        {quote.patientId ? (
          <p className="font-medium">{quote.patientName}</p>
        ) : (
          <QuotationPatient required patient={patient} onChange={setPatient} />
        )}
        <Input
          label="Nombre del tratamiento"
          id="treatment-title"
          name="title"
          defaultValue={quote.title}
          maxLength={120}
          required
        />
        <Input
          label="Sesiones estimadas (opcional)"
          id="sessions"
          name="sessions"
          type="number"
          min={1}
          max={1000}
        />
        <ul className="divide-y divide-border text-sm">
          {quote.items.map((item) => (
            <li className="flex justify-between gap-2 py-2" key={item.serviceId}>
              <span>
                {item.quantity} × {item.serviceName}
              </span>
              <span>{formatMinorCurrency(item.quantity * item.unitPriceMinor, quote.currency)}</span>
            </li>
          ))}
        </ul>
        <p className="text-right font-semibold">
          Presupuesto acordado {formatMinorCurrency(quote.totalMinor, quote.currency)}
        </p>
        <p className="text-sm text-muted">
          Al confirmar se creará un tratamiento aceptado con todos los servicios. Los abonos se registran en la
          cuenta del paciente.
        </p>
        {convert.error && (
          <p role="alert" className="text-danger">
            {convert.error.message}
          </p>
        )}
      </form>
    </ResponsiveModal>
  );
}
