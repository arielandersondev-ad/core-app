'use client';

import { Skeleton } from "@app/ui/skeleton";
import { Icon } from "@app/ui/icons";
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { CreateOrganizationDialog } from '@/features/organization/components/create-organization-dialog';
import {
  useBranchesByOrganizations,
  useBranchSummary,
  useOrganizationPage,
} from '@/features/organization/hooks/use-organizations';
import { CreateUserDialog } from '@/features/user/components/create-user-dialog';
import { useUserPage, useUserTotalsByOrganization } from '@/features/user/hooks/use-users';
import { Avatar, Badge, Icons } from '@/shared/components/ui';
import { apiErrorMessage } from '@/infrastructure/http/api-error';

function timeAgo(iso: string): string {
  const elapsed = Math.max(0, Date.now() - new Date(iso).getTime());
  const hours = Math.floor(elapsed / 3_600_000);

  if (hours < 1) return 'hace menos de 1h';
  if (hours < 24) return `hace ${hours}h`;

  return `hace ${Math.floor(hours / 24)}d`;
}

export default function Dashboard() {
  const router = useRouter();
  const [isCreateUserOpen, setIsCreateUserOpen] = useState(false);
  const [isCreateOrganizationOpen, setIsCreateOrganizationOpen] = useState(false);
  // Totales y listas cortas salen de consultas filtradas, no de la primera página
  // (HAG-141 usuarios, HAG-143 organizaciones y sucursales).
  const activeOrganizationsQuery = useOrganizationPage({ status: 'ACTIVE', limit: 4 });
  const branchSummaryQuery = useBranchSummary();
  const activeUsersQuery = useUserPage({ status: 'ACTIVE', limit: 1 });
  const recentUsersQuery = useUserPage({ sort: 'recent', limit: 4 });
  const visibleOrganizations = activeOrganizationsQuery.data?.items ?? [];
  const visibleOrganizationIds = visibleOrganizations.map((organization) => organization.id);
  const branchQueries = useBranchesByOrganizations(visibleOrganizationIds);
  const userTotalQueries = useUserTotalsByOrganization(visibleOrganizationIds);
  const maxUsers = Math.max(1, ...userTotalQueries.map((query) => query.data?.total ?? 0));

  const recentUsers = recentUsersQuery.data?.items ?? [];
  const activeOrganizationsTotal = activeOrganizationsQuery.data?.total ?? '—';
  const activeBranches = branchSummaryQuery.data?.active ?? '—';
  const activeUsers = activeUsersQuery.data?.total ?? '—';
  const queries = [
    activeOrganizationsQuery,
    branchSummaryQuery,
    activeUsersQuery,
    recentUsersQuery,
    ...userTotalQueries,
    ...branchQueries,
  ];
  const isPending = queries.some((query) => query.isPending);
  const failedQuery = queries.find((query) => query.isError);
  const hasError = failedQuery !== undefined;

  if (queries.every(query => query.isPending)) {
    return <div className="workspace-dashboard"><Skeleton layout="dashboard" message="Cargando resumen…" /></div>;
  }

  function retryQueries() {
    queries.forEach((query) => void query.refetch());
  }

  return (
    <div className="workspace-dashboard @container">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-2">
        <div>
          <h1 className="workspace-title">
            {activeOrganizationsTotal}{' '}
            <span className="text-muted">
              {activeOrganizationsTotal === 1 ? 'cliente activo' : 'clientes activos'}
            </span>
          </h1>
          <p className="mt-2 text-sm text-muted first-letter:uppercase">
            {new Date().toLocaleDateString('es-BO', {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
              year: 'numeric',
            })}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="workspace-action"
            data-primary
            onClick={() => setIsCreateOrganizationOpen(true)}
          >
            {Icons.plus}{' '}
            <span className="min-[360px]:hidden" aria-hidden="true">
              Organización
            </span>
            <span className="max-[360px]:sr-only">Nueva organización</span>
          </button>
          <button type="button" className="workspace-action" onClick={() => setIsCreateUserOpen(true)}>
            {Icons.user} Nuevo usuario
          </button>
        </div>
      </div>

      {isPending && (
        <p role="status" className="text-sm text-muted">
          Actualizando resumen…
        </p>
      )}
      {hasError && (
        <div role="alert" className="rounded-md border border-danger p-4 text-sm text-danger">
          {apiErrorMessage(failedQuery?.error, 'No se pudo cargar todo el resumen.')}
          <button type="button" onClick={retryQueries} className="ml-2 underline">
            Reintentar
          </button>
        </div>
      )}

      <div className="grid gap-[var(--panel-gap)] @3xl:grid-cols-[minmax(0,2fr)_minmax(14rem,1fr)]">
        <section className="workspace-panel">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2>Usuarios por cliente</h2>
            <button className="workspace-action" type="button" onClick={() => router.push('/organizations')}>
              Ver clientes <Icon name="open" />
            </button>
          </div>
          {!isPending && !hasError && !visibleOrganizations.length && (
            <p className="py-6 text-sm text-muted">No hay organizaciones activas.</p>
          )}
          {visibleOrganizations.map((org, index) => {
            const count = userTotalQueries[index]?.data?.total;
            const branches = branchQueries[index]?.data?.length;
            return (
              <button
                key={org.id}
                type="button"
                onClick={() => router.push(`/organizations/${org.id}`)}
                className="workspace-row grid w-full grid-cols-[1fr_auto] items-center gap-x-3 gap-y-2 py-3 text-left"
              >
                <span className="min-w-0 truncate text-sm font-medium">{org.name}</span>
                <span className="text-xs text-muted">
                  {branches ?? '—'} {branches === 1 ? 'sucursal' : 'sucursales'}
                </span>
                <span aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-[var(--soft-fill)]">
                  <span
                    className="block h-full rounded-full bg-linear-to-r from-primary/50 to-primary"
                    style={{ width: `${((count ?? 0) / maxUsers) * 100}%` }}
                  />
                </span>
                <span className="text-right text-xs">
                  {count ?? '—'} {count === 1 ? 'usuario' : 'usuarios'}
                </span>
              </button>
            );
          })}
        </section>

        <div className="grid gap-[var(--panel-gap)] @xs:grid-cols-2 @3xl:grid-cols-1">
          <button
            type="button"
            className="workspace-panel workspace-metric"
            onClick={() => router.push('/users')}
          >
            <span>Usuarios activos {Icons.users}</span>
            <span className="workspace-number">{activeUsers}</span>
          </button>
          <button
            type="button"
            className="workspace-panel workspace-metric"
            onClick={() => router.push('/organizations')}
          >
            <span>Sucursales activas {Icons.branch}</span>
            <span className="workspace-number">{activeBranches}</span>
          </button>
        </div>
      </div>

      <section className="workspace-panel">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2>Usuarios recientes</h2>
          <button type="button" className="workspace-action" onClick={() => router.push('/users')}>
            Ver usuarios <Icon name="open" />
          </button>
        </div>
        {!isPending && !hasError && !recentUsers.length && (
          <p className="py-6 text-sm text-muted">No hay usuarios registrados.</p>
        )}
        {recentUsers.map((user) => {
          const name = `${user.firstName} ${user.lastName}`;
          const organizations = user.memberships.map((membership) => membership.organizationName).join(', ');
          return (
            <button
              key={user.id}
              type="button"
              onClick={() => router.push(`/users/${user.id}`)}
              className="workspace-row flex w-full items-center gap-3 py-3 text-left"
            >
              <Avatar name={name} size="sm" />
              <span className="grid min-w-0 flex-1 gap-1 @2xl:grid-cols-2">
                <span className="truncate text-sm font-medium">{name}</span>
                <span className="truncate text-xs text-muted @2xl:text-sm">
                  {organizations || 'Sin organización'}
                </span>
              </span>
              <span className="flex shrink-0 flex-col items-end gap-1 @2xl:flex-row @2xl:items-center @2xl:gap-6">
                <Badge
                  variant={
                    user.status === 'ACTIVE' ? 'active' : user.status === 'SUSPENDED' ? 'suspended' : 'inactive'
                  }
                >
                  {user.status === 'ACTIVE'
                    ? 'Activo'
                    : user.status === 'SUSPENDED'
                      ? 'Suspendido'
                      : 'Inactivo'}
                </Badge>
                <span className="text-right text-xs text-muted @2xl:w-24">{timeAgo(user.createdAt)}</span>
              </span>
            </button>
          );
        })}
      </section>

      <CreateUserDialog open={isCreateUserOpen} onClose={() => setIsCreateUserOpen(false)} />
      <CreateOrganizationDialog
        open={isCreateOrganizationOpen}
        onClose={() => setIsCreateOrganizationOpen(false)}
      />
    </div>
  );
}
