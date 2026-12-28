"use client";

import { useDiscardChanges } from "@app/ui/confirm";
import { useState } from "react";
import { useToasts } from "@app/ui/notifications";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuthenticatedSession } from "@/infrastructure/auth/authenticated-session";
import { Button, Input, ResponsiveModal } from "@/shared/components/ui";
import { minorToInputValue, parseAmountToMinor } from "@/features/billing/utils/money";
import { catalogKey, save, type DentalService } from "./api";

export function ServiceEditor({ service, close, prefill }: { service: DentalService | null; close: () => void; prefill?: { name?: string; priceMinor?: number } }) {
  const { pushToast } = useToasts();
  const session = useAuthenticatedSession();
  const client = useQueryClient();
  const mutation = useMutation({
    mutationFn: async (form: FormData) => {
      const name = String(form.get("name")).trim();
      const basePriceMinor = parseAmountToMinor(String(form.get("price")));
      if (!name || basePriceMinor === null)
        throw new Error("Ingresa el nombre y un precio válido con hasta dos decimales.");
      const body = {
        name,
        basePriceMinor,
        code: form.get("code"),
        category: form.get("category"),
        description: form.get("description"),
        durationMinutes: form.get("duration") ? Number(form.get("duration")) : null,
        isActive: form.has("active"),
      };
      return save<DentalService>(
        session,
        service ? "services/" + service.id : "services",
        body,
        service ? "PATCH" : "POST",
      );
    },
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: catalogKey }),
        client.invalidateQueries({
          predicate: ({ queryKey }) => queryKey[0] === "clinical-encounters" && queryKey[2] === "reference-data",
        }),
      ]);
      close();
      pushToast(service ? "Servicio actualizado." : "Servicio creado.");
    },
  });
  const [dirty, setDirty] = useState(false);
  const [errors, setErrors] = useState<{ name?: string; price?: string }>({});
  const { requestClose, confirmation } = useDiscardChanges(dirty, mutation.isPending, close);
  return (
    <>
    <ResponsiveModal
      open
      title={service ? "Editar servicio" : "Nuevo servicio"}
      onClose={requestClose}
      footer={
        <>
          <Button variant="outline" disabled={mutation.isPending} onClick={requestClose}>
            Cancelar
          </Button>
          <Button form="service-editor" type="submit" loading={mutation.isPending} disabled={mutation.isPending}>
            Guardar
          </Button>
        </>
      }
    >
      <form
        id="service-editor"
        onSubmit={(event) => {
          event.preventDefault();
          const form = event.currentTarget;
          const data = new FormData(form);
          const name = String(data.get("name")).trim() ? undefined : "Escribe el nombre del servicio.";
          const price = parseAmountToMinor(String(data.get("price"))) === null
            ? "Ingresa un precio válido con hasta dos decimales." : undefined;
          setErrors({ name, price });
          if (name || price) {
            form.querySelector<HTMLInputElement>(name ? "#service-name" : "#service-price")?.focus();
            return;
          }
          if (!mutation.isPending) mutation.mutate(data);
        }}
        onChange={(event) => {
          const target = event.target;
          if (!(target instanceof HTMLInputElement)) return;
          setErrors(previous => ({ ...previous, [target.name]: undefined }));
          setDirty(Array.from(event.currentTarget.querySelectorAll("input")).some(input =>
            input.type === "checkbox" ? input.checked !== input.defaultChecked : input.value !== input.defaultValue
          ));
        }}
        className="space-y-4"
      >
        <Input
          id="service-name" error={errors.name}
          name="name"
          label="Nombre"
          required
          maxLength={150}
          defaultValue={service?.name ?? prefill?.name}
        />
        <div className="grid grid-cols-2 gap-3">
          <Input id="service-code" name="code" label="Código" maxLength={40} defaultValue={service?.code ?? ""} />
          <Input
            id="service-category"
            name="category"
            label="Categoría"
            maxLength={100}
            defaultValue={service?.category ?? ""}
          />
          <Input
            id="service-price" error={errors.price}
            name="price"
            label={"Precio base (" + (service?.currency ?? "BOB") + ")"}
            inputMode="decimal"
            required
            hint={prefill?.priceMinor != null && service?.basePriceMinor != null ? "Precio anterior: " + minorToInputValue(service.basePriceMinor) : undefined}
            defaultValue={prefill?.priceMinor != null ? minorToInputValue(prefill.priceMinor) : service?.basePriceMinor == null ? "" : minorToInputValue(service.basePriceMinor)}
          />
          <Input
            id="service-duration"
            name="duration"
            label="Duración (min)"
            type="number"
            min={1}
            max={2147483647}
            defaultValue={service?.durationMinutes ?? ""}
          />
        </div>
        <Input
          id="service-description"
          name="description"
          label="Descripción"
          maxLength={2000}
          defaultValue={service?.description ?? ""}
        />
        <label className="flex items-center gap-2 text-sm">
          <input name="active" type="checkbox" defaultChecked={service?.isActive ?? true} />
          Servicio activo
        </label>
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
