"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuthenticatedSession } from "@/infrastructure/auth/authenticated-session";
import { PageContainer, PageHeader } from "@/shared/components/layout";
import { Button, Icons, Select, StatusMessage } from "@/shared/components/ui";
import { DynamicTable } from "@/shared/components/data-table";
import { formatMinorCurrency } from "@/shared/utils/formatters";
import { ServiceEditor } from "./service-editor";
import { catalogKey, listServices, type DentalService } from "./api";

export function ServicesPage() {
  const session = useAuthenticatedSession();
  const can = (action: string) => session.permissions.includes("dentistry:services:" + action);
  const [editing, setEditing] = useState<DentalService | null | undefined>();
  const [category, setCategory] = useState("");
  const [status, setStatus] = useState("");
  const catalog = useQuery({ queryKey: catalogKey, queryFn: listServices, enabled: can("read") });
  const services = catalog.data ?? [];
  const categories = [
    ...new Set(services.map((service) => service.category).filter((value): value is string => !!value)),
  ].sort();
  const filtered = services.filter(
    (service) => (!category || service.category === category) && (!status || String(service.isActive) === status),
  );
  if (!can("read"))
    return <StatusMessage variant="error" message="Necesitas permiso para consultar el catálogo." />;
  return (
    <PageContainer>
      <PageHeader
        title="Servicios"
        action={
          <div className="flex flex-wrap gap-2">
            {can("create") && (
              <Button leftIcon={Icons.plus} onClick={() => setEditing(null)}>
                Nuevo servicio
              </Button>
            )}
          </div>
        }
      />
      {catalog.isPending ? (
        <StatusMessage variant="loading" message="Cargando servicios…" />
      ) : catalog.isError ? (
        <StatusMessage variant="error" message="No se pudo cargar el catálogo." />
      ) : (
        <>
          <div className="my-4 grid max-w-lg grid-cols-2 gap-3">
            <Select id="category" label="Categoría" value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">Todas</option>
              {categories.map((value) => (
                <option key={value}>{value}</option>
              ))}
            </Select>
            <Select id="status" label="Estado" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">Todos</option>
              <option value="true">Activos</option>
              <option value="false">Inactivos</option>
            </Select>
          </div>
          <DynamicTable<DentalService>
            key={JSON.stringify([category, status])}
            data={filtered}
            actionsMode="buttons"
            emptyMessage="No se encontraron servicios"
            columns={[
              { key: "code", label: "Código", hideOnMobile: true },
              { key: "name", label: "Servicio", sortable: true },
              { key: "category", label: "Categoría", hideOnMobile: true, sortable: true },
              {
                key: "basePriceMinor",
                label: "Precio",
                sortable: true,
                render: (_, row) =>
                  row.basePriceMinor === null
                    ? "Sin precio"
                    : formatMinorCurrency(row.basePriceMinor, row.currency ?? "BOB"),
              },
              {
                key: "isActive",
                label: "Estado",
                render: (_, row) => (
                  <span className={row.isActive ? "text-success" : "text-muted"}>
                    {row.isActive ? "Activo" : "Inactivo"}
                  </span>
                ),
              },
            ]}
            actions={can("update") ? [{ label: "Editar", onClick: setEditing }] : []}
          />
        </>
      )}
      {editing !== undefined && <ServiceEditor service={editing} close={() => setEditing(undefined)} />}
    </PageContainer>
  );
}
