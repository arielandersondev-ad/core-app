"use client";

import { useState } from "react";
import { ClinicTeam } from "@/features/my-clinic/components/clinic-team";
import { canViewTeam } from "@/shared/plan/plan-access";
import { PageContainer, PageHeader } from "@/shared/components/layout";
import { Button } from "@/shared/components/ui";
import { useAuthenticatedSession } from "@/infrastructure/auth/authenticated-session";
import { BRANCH_SWITCH_PERMISSION } from "@/infrastructure/auth/session";
import { ApiError } from "@/infrastructure/http/api-error";
import { BranchList } from "@/features/my-clinic/components/branch-list";
import { useMyBranches } from "@/features/my-clinic/hooks/use-my-branches";
import { useSwitchBranch } from "@/features/my-clinic/hooks/use-switch-branch";

const DESCRIPTION = "Trabajas en una sucursal a la vez. Elige en cuál quieres trabajar ahora.";

/** "Mi clínica" (HAG-103): sucursales asignadas y cambio de sucursal activa. */
export function MyClinicPage() {
  const session = useAuthenticatedSession();
  const canSwitch = session.permissions.includes(BRANCH_SWITCH_PERMISSION);
  const canManage = canViewTeam(session.plan, session.permissions);
  const [section, setSection] = useState<"branches" | "team">("branches");
  const showTeam = canManage && (!canSwitch || section === "team");

  if (!canSwitch && !canManage) {
    return (
      <PageContainer>
        <PageHeader title="Mi clínica" />
        <div role="alert" className="rounded-xl border border-border bg-surface p-8 text-center">
          <p className="text-sm text-foreground">No tienes acceso a las secciones de Mi clínica.</p>
          <p className="mt-1 text-xs text-muted">
            Consulta con la persona que administra tu clínica.
          </p>
        </div>
      </PageContainer>
    );
  }

  return (
    <PageContainer>
      <PageHeader title="Mi clínica" />
      {canSwitch && canManage && (
        <div role="group" aria-label="Sección de Mi clínica" className="mb-5 flex gap-1 rounded-xl border border-border bg-surface p-1 sm:w-fit">
          {(["branches", "team"] as const).map((value) => (
            <Button key={value} className="min-h-11 flex-1 sm:flex-none" aria-pressed={section === value}
              variant={section === value ? "primary" : "ghost"} onClick={() => setSection(value)}>
              {value === "team" ? "Equipo" : "Sucursales"}
            </Button>
          ))}
        </div>
      )}
      {showTeam ? <ClinicTeam /> : <Branches />}
    </PageContainer>
  );
}

function Branches() {
  const branchesQuery = useMyBranches();
  const { switchTo, isPending, pendingBranchId, error } = useSwitchBranch();
  return (
    <section aria-label="Sucursales">
      <p className="mb-4 text-sm text-muted">{DESCRIPTION}</p>
      {error && (
        <p role="alert" className="mb-4 rounded-lg bg-[var(--danger-subtle)] p-3 text-sm text-[var(--danger)]">
          {error}
        </p>
      )}
      {branchesQuery.isPending ? (
        <p role="status" className="rounded-xl border border-border bg-surface p-8 text-center text-sm text-muted">
          Cargando sucursales…
        </p>
      ) : branchesQuery.isError ? (
        <div role="alert" className="space-y-4 rounded-xl border border-border bg-surface p-8 text-center">
          <p className="text-sm text-foreground">
            {branchesQuery.error instanceof ApiError && branchesQuery.error.status === 403
              ? "No tienes permiso para ver las sucursales."
              : "No se pudieron cargar las sucursales. Inténtalo nuevamente."}
          </p>
          <Button variant="outline" onClick={() => { void branchesQuery.refetch(); }}>
            Reintentar
          </Button>
        </div>
      ) : branchesQuery.data.branches.length === 0 ? (
        <p className="rounded-xl border border-border bg-surface p-8 text-center text-sm text-muted">
          Tu cuenta no tiene sucursales activas asignadas. Pide a un administrador que te asigne una.
        </p>
      ) : (
        <BranchList
          branches={branchesQuery.data.branches}
          pendingBranchId={pendingBranchId}
          disabled={isPending}
          onSwitch={switchTo}
        />
      )}
    </section>
  );
}
