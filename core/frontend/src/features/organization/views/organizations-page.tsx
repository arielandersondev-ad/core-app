"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { isAxiosError } from 'axios';
import {
  EmptyState,
  CompactStatSummary,
  type CompactStatItem,
  StatCard,
  Icons,
  MobileFloatingActionMenu,
  MobileFilterSheet,
  FilterTriggerButton,
  PullToRefresh,
  ResponsiveModal,
  ModalFooter,
  Select,
  Button,
} from "@/shared/components/ui";
import { OrganizationMobileCard } from "../components/organization-mobile-card";
import { OrganizationTable } from "../components/organization-table";
import { CreateOrganizationButton } from "../components/create-organization-button";
import { useOrganizationPage, useOrganizations } from '../hooks/use-organizations';
import { COUNTRY_OPTIONS } from '../data/location-options';
import type { ListOrganizationsParams } from '../types/organization-list';

const PAGE_SIZE = 20;

type StatusFilter = "all" | "active" | "inactive";

function SearchIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      aria-hidden="true"
      className="size-5"
    >
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-4-4" />
    </svg>
  );
}

export function OrganizationsPage() {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [country, setCountry] = useState("all");
  const [page, setPage] = useState(1);
  const [isFilterSheetOpen, setIsFilterSheetOpen] = useState(false);
  const [isCreateOrgOpen, setIsCreateOrgOpen] = useState(false);
  const [isCreateBranchOpen, setIsCreateBranchOpen] = useState(false);
  const [branchOrganizationId, setBranchOrganizationId] = useState("");
  const [branchError, setBranchError] = useState("");

  // Búsqueda, estado y país se filtran en el backend y el listado se pagina (HAG-143).
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [search]);

  const baseFilters: ListOrganizationsParams = {
    search: debouncedSearch.trim() || undefined,
    country: country === "all" ? undefined : country,
  };
  const query = useOrganizationPage({
    ...baseFilters,
    status: status === "all" ? undefined : status.toUpperCase(),
    page,
    limit: PAGE_SIZE,
  });
  // Contadores de las pestañas con los mismos filtros de búsqueda y país.
  const allCountQuery = useOrganizationPage({ ...baseFilters, limit: 1 });
  const activeCountQuery = useOrganizationPage({ ...baseFilters, status: "ACTIVE", limit: 1 });
  const inactiveCountQuery = useOrganizationPage({ ...baseFilters, status: "INACTIVE", limit: 1 });
  // Selector del alta de sucursal: necesita todas las organizaciones.
  const allOrganizations = useOrganizations();

  const organizations = useMemo(() => query.data?.items ?? [], [query.data]);
  const filteredTotal = query.data?.total ?? 0;
  const totalCount = allCountQuery.data?.total ?? 0;
  const activeCount = activeCountQuery.data?.total ?? 0;
  const inactiveCount = inactiveCountQuery.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(filteredTotal / PAGE_SIZE));
  const error = query.isError
    ? (isAxiosError(query.error) && typeof query.error.response?.data?.message === 'string'
      ? query.error.response.data.message
      : 'No se pudo cargar el listado de organizaciones.')
    : null;

  const changeStatus = (value: StatusFilter) => {
    setStatus(value);
    setPage(1);
  };
  const changeCountry = (value: string) => {
    setCountry(value);
    setPage(1);
  };

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (status !== "all") count++;
    if (country !== "all") count++;
    return count;
  }, [status, country]);

  const handleClearFilters = () => {
    changeStatus("all");
    changeCountry("all");
  };

  // Compact metrics for mobile strip (< 1024px)
  const compactMetrics: CompactStatItem[] = useMemo(
    () => [
      {
        id: "total",
        label: "Total",
        value: totalCount,
        icon: Icons.building,
      },
      {
        id: "active",
        label: "Activas",
        value: activeCount,
        variant: "success",
        icon: Icons.check,
      },
      {
        id: "inactive",
        label: "Inactivas",
        value: inactiveCount,
        variant: "neutral",
        icon: Icons.shield,
      },
    ],
    [totalCount, activeCount, inactiveCount]
  );

  return (
    <section className="mx-auto flex w-full max-w-[1440px] flex-col p-4 sm:p-6 lg:p-8">
      {/* 1. Header */}
      <header className="flex items-start justify-between gap-4">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-primary">
            Administración
          </p>

          <h2 className="mt-2 text-2xl font-semibold tracking-tight text-foreground lg:text-3xl">
            Organizaciones
          </h2>

          <p className="mt-1 text-sm text-muted">
            Organizaciones registradas en la plataforma.
          </p>
        </div>

        <CreateOrganizationButton
          open={isCreateOrgOpen}
          onOpenChange={setIsCreateOrgOpen}
        />
      </header>

      {/* 2. KPIs Bimodales */}
      {/* Móvil / Tablet (< 1024px / lg:hidden): CompactStatSummary minimalista */}
      <div className="mt-6 lg:hidden">
        <CompactStatSummary
          items={compactMetrics}
          variant="pill"
          className="py-1"
        />
      </div>

      {/* Desktop (>= 1024px / lg:grid): 3 StatCards tradicionales */}
      <div className="mt-6 hidden lg:grid grid-cols-3 gap-3.5">
        <StatCard
          label="Total Organizaciones"
          value={totalCount}
          sublabel="En plataforma central"
          icon={Icons.building}
        />
        <StatCard
          label="Organizaciones Activas"
          value={activeCount}
          sublabel="Con estado activo"
          variant="success"
          icon={Icons.check}
        />
        <StatCard
          label="Organizaciones Inactivas"
          value={inactiveCount}
          sublabel="Desactivadas o en pausa"
          variant="default"
          icon={Icons.shield}
        />
      </div>

      {query.isPending && (
        <p role="status" className="mt-6 text-sm text-muted">
          Cargando organizaciones…
        </p>
      )}

      {error && (
        <div
          role="alert"
          className="mt-6 rounded-lg border border-danger p-4 text-sm text-danger"
        >
          {error}{' '}
          <button
            type="button"
            onClick={() => void query.refetch()}
            className="ml-2 underline font-semibold"
          >
            Reintentar
          </button>
        </div>
      )}

      {/* 3. Filtros y Búsqueda */}
      {/* Móvil (< 768px / md:hidden): Barra compacta en una sola fila (Búsqueda rápida + FilterTriggerButton) */}
      <div className="mt-6 flex items-center gap-2 md:hidden">
        <label className="relative block min-w-0 flex-1">
          <span className="sr-only">Buscar organizaciones</span>
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted">
            <SearchIcon />
          </span>
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Buscar organización, país o NIT..."
            className="h-10 w-full rounded-md border border-border bg-surface pl-10 pr-3 text-sm text-foreground placeholder:text-muted focus:border-primary focus:outline-none"
          />
        </label>
        <FilterTriggerButton
          activeCount={activeFilterCount}
          onClick={() => setIsFilterSheetOpen(true)}
        />
      </div>

      {/* Desktop (>= 768px / hidden md:flex): Búsqueda tradicional */}
      <div className="mt-6 hidden md:flex items-center gap-2">
        <label className="relative block min-w-0 flex-1 lg:max-w-xl">
          <span className="sr-only">Buscar organizaciones</span>

          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted">
            <SearchIcon />
          </span>

          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Buscar organización, país o NIT..."
            className={[
              "h-11 w-full rounded-lg border border-border",
              "bg-surface pl-11 pr-4 text-sm text-foreground",
              "placeholder:text-muted",
              "focus:border-primary focus:outline-none focus:ring-1",
              "focus:ring-primary",
            ].join(" ")}
          />
        </label>
      </div>

      {/* Desktop (>= 768px / hidden md:flex): Tabs de estado tradicionales */}
      <div
        role="group"
        aria-label="Filtrar organizaciones por estado"
        className="mt-4 hidden md:flex border-b border-border"
      >
        <button
          type="button"
          aria-pressed={status === "all"}
          onClick={() => changeStatus("all")}
          className={[
            "relative flex min-h-12 flex-1 items-center justify-center gap-2",
            "px-2 text-sm font-medium lg:flex-none lg:px-4",
            status === "all"
              ? "text-primary after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-primary"
              : "text-muted hover:text-foreground",
          ].join(" ")}
        >
          Todas
          <span className="rounded-full bg-primary-subtle px-2 py-0.5 text-xs">
            {totalCount}
          </span>
        </button>

        <button
          type="button"
          aria-pressed={status === "active"}
          onClick={() => changeStatus("active")}
          className={[
            "relative flex min-h-12 flex-1 items-center justify-center gap-2 px-2 text-sm lg:flex-none lg:px-4",
            status === "active"
              ? "font-medium text-primary after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-primary"
              : "text-muted hover:text-foreground",
          ].join(" ")}
        >
          Activas
          <span className="text-xs">{activeCount}</span>
        </button>

        <button
          type="button"
          aria-pressed={status === "inactive"}
          onClick={() => changeStatus("inactive")}
          className={[
            "relative flex min-h-12 flex-1 items-center justify-center gap-2 px-2 text-sm lg:flex-none lg:px-4",
            status === "inactive"
              ? "font-medium text-primary after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-primary"
              : "text-muted hover:text-foreground",
          ].join(" ")}
        >
          Inactivas
          <span className="text-xs">{inactiveCount}</span>
        </button>
      </div>

      {/* MobileFilterSheet para móvil (< 768px) */}
      <MobileFilterSheet
        isOpen={isFilterSheetOpen}
        onClose={() => setIsFilterSheetOpen(false)}
        title="Filtros de Organizaciones"
        activeCount={activeFilterCount}
        onClear={handleClearFilters}
        onApply={() => setIsFilterSheetOpen(false)}
      >
        <div className="flex flex-col gap-4">
          <Select
            label="Estado de organización"
            value={status}
            onChange={(e) => changeStatus(e.target.value as StatusFilter)}
          >
            <option value="all">Todas ({totalCount})</option>
            <option value="active">Activas ({activeCount})</option>
            <option value="inactive">Inactivas ({inactiveCount})</option>
          </Select>

          <Select
            label="País"
            value={country}
            onChange={(e) => changeCountry(e.target.value)}
          >
            <option value="all">Todos los países</option>
            {COUNTRY_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </div>
      </MobileFilterSheet>

      {/* 4. Listado Bimodal & EmptyState con PullToRefresh */}
      <PullToRefresh
        onRefresh={async () => {
          await query.refetch();
        }}
      >
        {!query.isPending && !error && organizations.length === 0 ? (
          <div className="flex-1 min-h-64 flex rounded-xl border border-dashed border-border bg-surface my-6">
            <EmptyState
              message="No se encontraron organizaciones"
              description={
                search || status !== "all" || country !== "all"
                  ? "Prueba ajustando los términos de búsqueda o los filtros aplicados."
                  : "Aún no hay organizaciones registradas en la plataforma."
              }
            />
          </div>
        ) : (
          <>
            {/* VISTA MÓVIL (< 768px / md:hidden): Tarjetas verticales */}
            <div className="mt-4 grid gap-3 md:hidden">
              {organizations.map((organization) => (
                <OrganizationMobileCard
                  key={organization.id}
                  organization={organization}
                />
              ))}
            </div>

            {/* VISTA DESKTOP (>= 768px / hidden md:block): Tabla tradicional */}
            <OrganizationTable
              organizations={organizations}
              total={filteredTotal}
            />

            {totalPages > 1 && (
              <nav
                aria-label="Paginación de organizaciones"
                className="mt-4 flex items-center justify-between gap-3 text-sm"
              >
                <Button
                  type="button"
                  variant="secondary"
                  disabled={page <= 1 || query.isFetching}
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                >
                  Anterior
                </Button>
                <span className="font-mono text-xs text-muted">
                  Página {page} de {totalPages}
                </span>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={page >= totalPages || query.isFetching}
                  onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
                >
                  Siguiente
                </Button>
              </nav>
            )}
          </>
        )}
      </PullToRefresh>

      {/* 5. Floating Action Menu para móvil (< 768px / md:hidden) */}
      <MobileFloatingActionMenu
        ariaLabel="Acciones de organizaciones"
        actions={[
          {
            id: "new-organization",
            label: "Nueva Organización",
            icon: Icons.building,
            variant: "primary",
            onClick: () => setIsCreateOrgOpen(true),
          },
          {
            id: "new-branch",
            label: "Nueva Sucursal",
            icon: Icons.branch,
            variant: "default",
            onClick: () => {
              setBranchError("");
              setIsCreateBranchOpen(true);
            },
          },
        ]}
      />

      {/*
        Antes este formulario validaba y se cerraba sin crear nada. El alta real (HAG-128)
        vive en la página de la organización: aquí solo se elige a cuál pertenece.
      */}
      <ResponsiveModal
        open={isCreateBranchOpen}
        onClose={() => setIsCreateBranchOpen(false)}
        title="Nueva Sucursal"
        description="Elige la organización; el alta continúa en su formulario."
        footer={
          <ModalFooter>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setIsCreateBranchOpen(false)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="primary"
              onClick={() => {
                if (!branchOrganizationId) {
                  setBranchError("Selecciona una organización");
                  return;
                }
                setIsCreateBranchOpen(false);
                router.push(`/organizations/${branchOrganizationId}/branches/create`);
              }}
            >
              Continuar
            </Button>
          </ModalFooter>
        }
      >
        <div className="flex flex-col gap-4 py-2">
          <Select
            label="Organización *"
            value={branchOrganizationId}
            disabled={allOrganizations.isPending || allOrganizations.isError}
            onChange={(e) => {
              setBranchOrganizationId(e.target.value);
              setBranchError("");
            }}
            error={branchError}
          >
            <option value="">
              {allOrganizations.isPending
                ? "Cargando organizaciones…"
                : allOrganizations.isError
                  ? "No se pudieron cargar"
                  : "Selecciona una organización"}
            </option>
            {(allOrganizations.data ?? [])
              .filter((org) => org.status.toUpperCase() === "ACTIVE")
              .map((org) => (
                <option key={org.id} value={org.id}>
                  {org.name}
                </option>
              ))}
          </Select>
        </div>
      </ResponsiveModal>
    </section>
  );
}
