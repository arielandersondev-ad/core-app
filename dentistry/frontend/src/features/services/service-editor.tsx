"use client";

import { useToasts } from "@app/ui/notifications";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuthenticatedSession } from "@/infrastructure/auth/authenticated-session";
import { Button, Input, ResponsiveModal } from "@/shared/components/ui";
import { minorToInputValue, parseAmountToMinor } from "@/features/billing/utils/money";
import { catalogKey, save, type DentalService } from "./api";

export function ServiceEditor({ service, close }: { service: DentalService | null; close: () => void }) {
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
  return (
    <ResponsiveModal
      open
      title={service ? "Editar servicio" : "Nuevo servicio"}
      onClose={() => {
        if (!mutation.isPending) close();
      }}
      footer={
        <>
          <Button variant="outline" disabled={mutation.isPending} onClick={close}>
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
          if (!mutation.isPending) mutation.mutate(new FormData(event.currentTarget));
        }}
        className="space-y-4"
      >
        <Input
          id="service-name"
          name="name"
          label="Nombre"
          required
          maxLength={150}
          defaultValue={service?.name}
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
            id="service-price"
            name="price"
            label={"Precio base (" + (service?.currency ?? "BOB") + ")"}
            inputMode="decimal"
            required
            defaultValue={service?.basePriceMinor == null ? "" : minorToInputValue(service.basePriceMinor)}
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
  );
}
