"use client";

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
  const branchesQuery = useMyBranches(canSwitch);
  const { switchTo, isPending, pendingBranchId, error } = useSwitchBranch();

  if (!canSwitch) {
    return (
      <PageContainer>
        <PageHeader title="Mi clínica" />
        <div role="alert" className="rounded-xl border border-border bg-surface p-8 text-center">
          <p className="text-sm text-foreground">No tienes permiso para cambiar de sucursal.</p>
          <p className="mt-1 text-xs text-muted">
            Solicita el permiso <code>{BRANCH_SWITCH_PERMISSION}</code> a un administrador.
          </p>
        </div>
      </PageContainer>
    );
  }

  return (
    <PageContainer>
      <PageHeader title="Mi clínica" description={DESCRIPTION} />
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
    </PageContainer>
  );
}
