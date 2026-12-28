"use client";

import { Skeleton } from "@app/ui/skeleton";
import { Icon } from "@app/ui/icons";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuthenticatedSession } from "@/infrastructure/auth/authenticated-session";
import { PageContainer, PageHeader } from "@/shared/components/layout";
import { Badge, Button, Icons, Select, StatusMessage } from "@/shared/components/ui";
import { DynamicTable } from "@/shared/components/data-table";
import { formatMinorCurrency } from "@/shared/utils/formatters";
import { QuotationHistory, QuotationDetail } from "./quotation-history";
import { QuotationEditor } from "./quotation-editor";
import type { Quotation } from "./quotations";
import { ServiceEditor } from "./service-editor";
import { catalogKey, listServices, type DentalService } from "./api";

export function ServicesPage() {
  const session = useAuthenticatedSession();
  const can = (action: string) => session.permissions.includes("dentistry:services:" + action);
  const canReadQuotes = session.permissions.includes("dentistry:quotations:read");
  const canCreateQuote = canReadQuotes && session.permissions.includes("dentistry:quotations:create");
  const params = useSearchParams();
  const requestedQuote = canCreateQuote && params.get("newQuotation") === "1";
  const [history, setHistory] = useState(false);
  const [detail, setDetail] = useState("");
  const [draft, setDraft] = useState<{ source?: Quotation; duplicate?: boolean }>();
  const [editing, setEditing] = useState<DentalService | null | undefined>();
  const [category, setCategory] = useState("");
  const [status, setStatus] = useState("");
  const catalog = useQuery({ queryKey: catalogKey, queryFn: listServices, enabled: can("read") });
  function closeDraft() {
    setDraft(undefined);
    if (requestedQuote) {
      const url = new URL(window.location.href);
      url.searchParams.delete("newQuotation");
      window.history.replaceState(null, "", url);
    }
  }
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
        title={canReadQuotes ? "Servicios y cotizaciones" : "Servicios"}
        action={
          <div className="flex flex-wrap gap-2">
            {can("create") && (
              <Button variant="outline" leftIcon={Icons.plus} onClick={() => setEditing(null)}>
                Nuevo servicio
              </Button>
            )}
            {canCreateQuote && (
              <Button disabled={!catalog.data} leftIcon={<Icon name="quote" />} onClick={() => setDraft({})}>
                Cotizar
              </Button>
            )}
          </div>
        }
      />
      {canReadQuotes && (
        <div className="ui-surface flex w-fit max-w-full flex-wrap gap-1 rounded-full p-1">
          <Button
            size="sm"
            variant={history ? "ghost" : "secondary"}
            leftIcon={<Icon name="dental" />} aria-pressed={!history}
            onClick={() => setHistory(false)}
          >
            Catálogo
          </Button>
          <Button
            size="sm"
            variant={history ? "secondary" : "ghost"}
            leftIcon={<Icon name="quote" />} aria-pressed={history}
            onClick={() => setHistory(true)}
          >
            Cotizaciones
          </Button>
        </div>
      )}
      {canReadQuotes && history ? (
        <QuotationHistory open={setDetail} />
      ) : catalog.isPending ? (
        <Skeleton layout="table" message="Cargando servicios…" />
      ) : catalog.isError ? (
        <StatusMessage variant="error" message="No se pudo cargar el catálogo." />
      ) : (
        <DynamicTable<DentalService>
          filterKey={JSON.stringify([category, status])}
          filterCount={Number(Boolean(category)) + Number(Boolean(status))}
          onClearFilters={() => { setCategory(""); setStatus(""); }}
          data={filtered}
          toolbarFilters={
            <div className="grid w-full max-w-lg grid-cols-2 gap-3">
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
          }
          actionsMode="buttons"
          emptyMessage="No se encontraron servicios"
          columns={[
            { key: "name", label: "Servicio", sortable: true },
            { key: "code", label: "Código", hideOnMobile: true },
            { key: "category", label: "Categoría", hideOnMobile: true, sortable: true },
            {
              key: "basePriceMinor",
              type: "number",
              label: "Precio",
              sortable: true,
              render: (_, row) => (
                <span className="font-medium tabular-nums">
                  {row.basePriceMinor === null
                    ? "Sin precio"
                    : formatMinorCurrency(row.basePriceMinor, row.currency ?? "BOB")}
                </span>
              ),
            },
            {
              key: "isActive",
              label: "Estado",
              render: (_, row) => (
                <Badge dot size="md" variant={row.isActive ? "active" : "inactive"}>
                  {row.isActive ? "Activo" : "Inactivo"}
                </Badge>
              ),
            },
          ]}
          actions={can("update") ? [{ label: "Editar", compact: { name: "edit", label: row => "Editar " + row.name }, onClick: setEditing }] : []}
        />
      )}
      {canReadQuotes && detail && (
        <QuotationDetail
          id={detail}
          close={() => setDetail("")}
          edit={(source, duplicate) => {
            setDetail("");
            setDraft({ source, duplicate });
          }}
        />
      )}
      {canReadQuotes && (draft || (requestedQuote && catalog.data)) && (
        <QuotationEditor
          {...draft}
          services={services}
          close={closeDraft}
          saved={(id) => {
            closeDraft();
            setHistory(true);
            setDetail(id);
          }}
        />
      )}
      {editing !== undefined && <ServiceEditor service={editing} close={() => setEditing(undefined)} />}
    </PageContainer>
  );
}
