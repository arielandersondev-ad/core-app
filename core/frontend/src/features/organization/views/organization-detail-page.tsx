'use client';

import { useMemo, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Badge, Avatar, Separator, Icons } from '@/shared/components/ui';
import Link from 'next/link';
import { useOrganization, useBranches } from '../hooks/use-organizations';
import { useUserPage, useUserTotalsByBranch } from '@/features/user/hooks/use-users';
import { useOrganizationPlanAssignments } from '@/features/plan/hooks/use-plans';
import type { OrganizationPlanAssignment } from '@/features/plan/types/plan';
import { CreateUserDialog } from '@/features/user/components/create-user-dialog';
import { formatDate } from '@/shared/utils/format';
import { apiErrorMessage } from '@/infrastructure/http/api-error';

const VISIBLE_USERS = 5;

/** Vigente: activa o en prueba y dentro de su periodo (misma regla que el cupo del backend). */
function isCurrentAssignment(assignment: OrganizationPlanAssignment, now: number): boolean {
  return (
    (assignment.status === 'ACTIVE' || assignment.status === 'TRIALING') &&
    new Date(assignment.startsAt).getTime() <= now &&
    new Date(assignment.endsAt).getTime() > now
  );
}

function InfoRow({ label, value }: { label: string; value?: string | null }) {
  return (
    <div className="px-4 py-3 md:px-0 md:py-2">
      <p className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="text-sm text-foreground mt-0.5 break-all">{value || '-'}</p>
    </div>
  );
}

export default function OrganizationDetail() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const orgId = params.id;

  const { data: org, isLoading: loadingOrgs, error: orgError } = useOrganization(orgId);
  const planAssignmentsQuery = useOrganizationPlanAssignments(orgId);
  const { data: rawBranches = [], isLoading: loadingBranches, error: branchesError } = useBranches(orgId);
  // Solo se muestran 5 miembros; el total es el del filtro en el backend (HAG-141).
  const { data: usersPage } = useUserPage({ organizationId: orgId, limit: VISIBLE_USERS });
  const orgUsersTotal = usersPage?.total ?? 0;
  const [isCreateUserOpen, setIsCreateUserOpen] = useState(false);

  // Usuarios por sucursal: total del filtro branchId en el backend (HAG-143).
  const branchUserTotals = useUserTotalsByBranch(orgId, rawBranches.map((b) => b.id));

  const branches = rawBranches.map((b, index) => ({
    id: b.id,
    name: b.name,
    city: b.city || '—',
    address: [b.addressLine1, b.city].filter(Boolean).join(', ') || 'Sin dirección registrada',
    usersCount: branchUserTotals[index]?.data?.total,
    status: b.status.toLowerCase() === 'active' ? 'active' : 'inactive',
  }));

  // Vigencia evaluada en el momento en que se leyeron las asignaciones.
  const plansReadAt = planAssignmentsQuery.dataUpdatedAt;
  const currentPlans = useMemo(
    () => (planAssignmentsQuery.data ?? []).filter((assignment) => isCurrentAssignment(assignment, plansReadAt)),
    [planAssignmentsQuery.data, plansReadAt],
  );
  const planError = planAssignmentsQuery.isError
    ? apiErrorMessage(planAssignmentsQuery.error, 'No se pudo cargar el plan.')
    : null;

  const orgUsers = useMemo(() => {
    return (usersPage?.items ?? [])
      .map((u) => ({
        id: u.id,
        name: `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.email,
        email: u.email,
        status: u.status.toLowerCase() === 'active' ? 'active' : 'inactive',
      }));
  }, [usersPage]);

  const activeBranches = branches.filter((b) => b.status === 'active');

  if (loadingOrgs || loadingBranches) {
    return (
      <div className="flex items-center justify-center h-full p-8">
        <p className="text-sm font-mono text-muted-foreground">Cargando organización...</p>
      </div>
    );
  }

  if (orgError ?? branchesError) {
    return (
      <div className="flex items-center justify-center h-full p-8">
        <p className="text-muted-foreground">{apiErrorMessage(orgError ?? branchesError, 'No se pudo cargar la organización.')}</p>
      </div>
    );
  }

  if (!org) {
    return (
      <div className="flex items-center justify-center h-full p-8">
        <p className="text-muted-foreground">Organización no encontrada</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full overflow-y-auto p-4 md:p-8 gap-6">
      {/* ── Header ── */}
      <div className="flex flex-col md:flex-row md:items-start gap-4 md:gap-5">
        <div className="w-14 h-14 md:w-16 md:h-16 rounded-sm bg-primary-subtle flex items-center justify-center font-display font-bold text-xl text-primary shrink-0">
          {org.name.slice(0, 2).toUpperCase()}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2 md:gap-3 mb-1">
            <h2 className="font-display text-xl md:text-2xl font-bold text-foreground">{org.name}</h2>
            <Badge variant={org.status.toLowerCase() === 'active' ? 'active' : 'inactive'}>
              {org.status.toLowerCase() === 'active' ? 'Activo' : 'Inactivo'}
            </Badge>
            {currentPlans.map((assignment) => (
              <span
                key={assignment.id}
                className="inline-flex items-center px-2 py-0.5 text-[10px] font-mono font-medium uppercase tracking-wider rounded-xs text-primary bg-primary-subtle"
              >
                {assignment.planName}
              </span>
            ))}
          </div>
          <p className="text-sm text-muted font-mono">
            {org.legalName || org.name} {org.taxId ? `· ${org.taxId}` : ''}
          </p>
        </div>
        <button
          onClick={() => router.push(`/organizations/${orgId}/branches/create`)}
          className="h-9 px-4 bg-primary text-primary-foreground rounded-sm text-sm font-display font-semibold flex items-center gap-1.5 hover:opacity-90 transition-opacity self-start md:self-center"
        >
          {Icons.plus} Nueva sucursal
        </button>
      </div>

      {/* ── Stats ── */}
      <div className="grid grid-cols-3 gap-3 md:gap-4">
        {[
          { label: 'Sucursales', value: branches.length },
          { label: 'Usuarios', value: orgUsersTotal },
          { label: 'Sucursales activas', value: activeBranches.length },
        ].map((stat) => (
          <div
            key={stat.label}
            className="bg-surface border border-border rounded-md p-3 md:p-4"
          >
            <p className="text-xl md:text-3xl font-display font-bold text-foreground">
              {stat.value}
            </p>
            <p className="text-[9px] md:text-[10px] font-mono uppercase tracking-widest text-muted mt-1">
              {stat.label}
            </p>
          </div>
        ))}
      </div>

      {/* ── Contenido: 2 columnas en desktop, 1 en mobile ── */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* Columna izquierda (2/3 en desktop): Sucursales + Usuarios */}
        <div className="md:col-span-2 flex flex-col gap-5">
          {/* Sucursales */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <p className="text-[10px] font-mono uppercase tracking-widest text-muted">Sucursales</p>
              <button
                onClick={() => router.push(`/organizations/${orgId}/branches/create`)}
                className="text-xs text-primary font-mono hover:underline flex items-center gap-1"
              >
                {Icons.plus} Nueva
              </button>
            </div>

            {/* Tabla desktop */}
            <div className="hidden md:block bg-surface border border-border rounded-md overflow-hidden">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-border bg-background/50">
                    {['Nombre', 'Ciudad', 'Usuarios', 'Estado', ''].map((h) => (
                      <th
                        key={h}
                        className="text-left px-4 py-2.5 text-[10px] font-mono uppercase tracking-widest text-muted"
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {branches.map((branch) => (
                    <tr
                      key={branch.id}
                      onClick={() => router.push(`/organizations/${orgId}/branches/${branch.id}`)}
                      className="border-b border-border last:border-0 hover:bg-background transition-colors cursor-pointer group"
                    >
                      <td className="px-4 py-3">
                        <p className="text-sm font-display font-semibold text-foreground">{branch.name}</p>
                      </td>
                      <td className="px-4 py-3 text-sm text-muted">{branch.city}</td>
                      <td className="px-4 py-3 text-sm font-display font-bold text-foreground">
                        {branch.usersCount ?? '…'}
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant={branch.status === 'active' ? 'active' : 'inactive'}>
                          {branch.status === 'active' ? 'Activa' : 'Inactiva'}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-muted opacity-0 group-hover:opacity-100 transition-opacity">
                        {Icons.chevronRight}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {branches.length === 0 && (
                <div className="py-8 text-center text-sm text-muted">No hay sucursales</div>
              )}
            </div>

            {/* Tarjetas mobile */}
            <div className="md:hidden flex flex-col gap-2">
              {branches.map((branch) => (
                <button
                  key={branch.id}
                  onClick={() => router.push(`/organizations/${orgId}/branches/${branch.id}`)}
                  className="w-full text-left bg-surface border border-border rounded-md active:opacity-70"
                >
                  <div className="flex items-center gap-3 px-4 py-3">
                    <span className="text-muted-foreground shrink-0">{Icons.mapPin}</span>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-display font-semibold text-foreground truncate">
                        {branch.name}
                      </p>
                      <p className="text-[11px] text-muted-foreground truncate">
                        {branch.address}
                      </p>
                      <div className="flex items-center gap-2 mt-1">
                        <Badge variant={branch.status === 'active' ? 'active' : 'inactive'}>
                          {branch.status === 'active' ? 'Activa' : 'Inactiva'}
                        </Badge>
                        <span className="text-[10px] font-mono text-muted-foreground">
                          {branch.usersCount ?? '…'} usuarios
                        </span>
                      </div>
                    </div>
                    <span className="text-muted-foreground shrink-0">{Icons.chevronRight}</span>
                  </div>
                </button>
              ))}
              {branches.length === 0 && (
                <div className="py-8 text-center text-sm text-muted">No hay sucursales</div>
              )}
            </div>
          </div>

          {/* Usuarios */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <p className="text-[10px] font-mono uppercase tracking-widest text-muted">
                Usuarios ({orgUsersTotal})
              </p>
              <button
                onClick={() => setIsCreateUserOpen(true)}
                className="text-xs text-primary font-mono hover:underline flex items-center gap-1"
              >
                {Icons.plus} Agregar
              </button>
            </div>
            <div className="bg-surface border border-border rounded-md overflow-hidden">
              {orgUsers.map((user, i) => (
                <div key={user.id}>
                  <button
                    onClick={() => router.push(`/users/${user.id}`)}
                    className="w-full flex items-center gap-3 px-4 py-3 hover:bg-background transition-colors text-left"
                  >
                    <Avatar name={user.name} size="sm" />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-display font-semibold text-foreground truncate">
                        {user.name}
                      </p>
                      <p className="text-[11px] font-mono text-muted truncate">{user.email}</p>
                    </div>
                    <Badge variant={user.status === 'active' ? 'active' : 'inactive'}>
                      {user.status === 'active' ? 'Activo' : 'Inac.'}
                    </Badge>
                  </button>
                  {i < orgUsers.length - 1 && <Separator />}
                </div>
              ))}
              {orgUsersTotal > orgUsers.length && (
                <>
                  <Separator />
                  <div className="px-4 py-3 text-center">
                    <p className="text-xs text-muted-foreground font-mono">
                      +{orgUsersTotal - orgUsers.length} más
                    </p>
                  </div>
                </>
              )}
              {orgUsers.length === 0 && (
                <div className="py-4 text-center text-sm text-muted">No hay usuarios</div>
              )}
            </div>
          </div>
        </div>

        {/* Columna derecha (1/3 en desktop): Información fiscal + Plan */}
        <div className="flex flex-col gap-4">
          <div className="bg-surface border border-border rounded-md p-5">
            <p className="text-[10px] font-mono uppercase tracking-widest text-muted mb-4">
              Datos fiscales
            </p>
            <div className="flex flex-col gap-3">
              <InfoRow label="Razón social" value={org.legalName || org.name} />
              <Separator />
              <InfoRow label="RUC / NIT" value={org.taxId || 'No registrado'} />
              <Separator />
              <InfoRow label="País" value={org.country || 'No especificado'} />
              <Separator />
              <InfoRow label="Registrado" value={formatDate(org.createdAt)} />
            </div>
          </div>

          <div className="bg-surface border border-border rounded-md p-5">
            <p className="text-[10px] font-mono uppercase tracking-widest text-muted mb-3">
              Plan actual
            </p>
            {planAssignmentsQuery.isPending ? (
              <p className="text-sm text-muted">Cargando plan…</p>
            ) : planError ? (
              <p className="text-sm text-muted">{planError}</p>
            ) : currentPlans.length === 0 ? (
              <p className="text-sm text-muted">Sin plan vigente</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {currentPlans.map((assignment) => (
                  <li key={assignment.id}>
                    <span className="inline-flex items-center px-2.5 py-1 text-xs font-mono font-medium uppercase tracking-wider rounded-xs text-primary bg-primary-subtle">
                      {assignment.planName}
                    </span>
                    <p className="mt-1 text-[11px] font-mono text-muted">
                      {assignment.status === 'TRIALING' ? 'En prueba' : 'Activo'} · vence {formatDate(assignment.endsAt)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
            {/* Las asignaciones se gestionan en Planes, donde está el diálogo de asignación. */}
            <Link
              href="/plans"
              className="mt-3 flex w-full h-8 items-center justify-center text-xs font-semibold text-primary border border-primary/30 rounded-sm hover:bg-primary-subtle transition-colors"
            >
              Gestionar planes
            </Link>
          </div>
        </div>
      </div>

      {isCreateUserOpen && (
        <CreateUserDialog
          open={isCreateUserOpen}
          onClose={() => setIsCreateUserOpen(false)}
          initialAssignment={{ organizationId: orgId }}
        />
      )}
    </div>
  );
}
