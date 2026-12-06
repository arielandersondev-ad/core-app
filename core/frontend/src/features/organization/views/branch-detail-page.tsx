'use client';

import { useMemo, useState, type FormEvent } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { isAxiosError } from 'axios';
import {
  Badge,
  Button,
  Separator,
  Avatar,
  Icons,
  type BadgeVariant,
} from '@/shared/components/ui';
import { Modal } from '@/shared/components/ui/Modal';
import { useOrganizations, useBranches, useChangeBranchStatus } from '../hooks/use-organizations';
import { useAllUsers } from '@/features/user/hooks/use-users';
import { CreateUserDialog } from '@/features/user/components/create-user-dialog';
import { formatDate } from '@/shared/utils/format';
import { TOO_MANY_REQUESTS_MESSAGE } from '@/infrastructure/http/rate-limit';
import type { Branch, BranchStatusAction } from '../types/branch';

const MEMBERSHIP_STATUS_LABELS: Record<string, { label: string; variant: BadgeVariant }> = {
  ACTIVE: { label: 'Activo', variant: 'active' },
  SUSPENDED: { label: 'Suspendido', variant: 'suspended' },
  INVITED: { label: 'Invitado', variant: 'neutral' },
  LEFT: { label: 'Retirado', variant: 'inactive' },
};

const STATUS_ACTIONS: Record<
  BranchStatusAction,
  { label: string; title: string; explanation: string; danger: boolean; done: string }
> = {
  deactivate: {
    label: 'Desactivar',
    title: 'Desactivar sucursal',
    explanation:
      'Deja de estar disponible para iniciar sesión y trabajar en ella. Los usuarios asignados conservan la asignación y la recuperan si se reactiva. Las sesiones de Dentistry ya abiertas en esta sucursal pueden seguir hasta 30 minutos.',
    danger: true,
    done: 'Sucursal desactivada.',
  },
  reactivate: {
    label: 'Reactivar',
    title: 'Reactivar sucursal',
    explanation:
      'Vuelve a estar disponible para sus usuarios asignados. Cuenta para el límite de sucursales del plan.',
    danger: false,
    done: 'Sucursal reactivada.',
  },
};

const ERROR_MESSAGES: Record<string, string> = {
  LAST_ACTIVE_BRANCH:
    'Es la única sucursal activa de la organización. Reactiva o crea otra antes de desactivarla.',
  PLAN_LIMIT_REACHED: 'El plan de la organización no admite más sucursales activas.',
  BRANCH_NOT_FOUND: 'La sucursal ya no existe.',
  BRANCH_STATUS_CONFLICT: 'La sucursal no está en un estado que permita este cambio.',
};

function changeErrorMessage(error: unknown): string {
  if (isAxiosError(error)) {
    const data = error.response?.data as { code?: unknown; message?: unknown } | undefined;
    if (data?.code === 'PLAN_LIMIT_REACHED' && typeof data.message === 'string') return data.message;
    if (typeof data?.code === 'string' && ERROR_MESSAGES[data.code]) return ERROR_MESSAGES[data.code];
    const status = error.response?.status;
    if (status === 400) return 'Revisa el motivo: admite hasta 500 caracteres.';
    if (status === 401) return 'Tu sesión expiró. Vuelve a iniciar sesión.';
    if (status === 403) return 'No tienes permiso para cambiar el estado de las sucursales.';
    if (status === 404) return ERROR_MESSAGES.BRANCH_NOT_FOUND;
    if (status === 429) return TOO_MANY_REQUESTS_MESSAGE;
  }
  return 'No se pudo completar el cambio. Inténtalo de nuevo.';
}

/** Dirección con los campos que tenga la sucursal; null si no tiene ninguno. */
function formatAddress(branch: Branch): string | null {
  const parts = [
    branch.addressLine1,
    branch.addressLine2,
    branch.city,
    branch.state,
    branch.postalCode,
    branch.country,
  ].filter((part): part is string => Boolean(part?.trim()));
  return parts.length > 0 ? parts.join(', ') : null;
}

function InfoRow({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="flex items-center gap-3 px-4 py-3.5">
      <span className="text-muted-foreground shrink-0">{icon}</span>
      <div className="flex-1 min-w-0">
        <p className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">{label}</p>
        <p className="text-sm text-foreground mt-0.5 truncate">{value}</p>
      </div>
    </div>
  );
}

type BranchDetailProps = {
  /** La sesión tiene `branches:update` (ayuda visual: el backend decide). */
  canChangeStatus: boolean;
};

export default function BranchDetail({ canChangeStatus }: BranchDetailProps) {
  const params = useParams<{ id: string; branchId: string }>();
  const router = useRouter();
  const orgId = params.id;
  const branchId = params.branchId;

  const { data: orgs = [], isLoading: loadingOrgs } = useOrganizations();
  const { data: rawBranches = [], isLoading: loadingBranches } = useBranches(orgId);
  // Todas las páginas de los asignados a la sucursal: la lista se muestra completa (HAG-141).
  const { data: rawUsers = [] } = useAllUsers({ organizationId: orgId, branchId });
  const statusMutation = useChangeBranchStatus();
  const [isCreateUserOpen, setIsCreateUserOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<BranchStatusAction | null>(null);
  const [reason, setReason] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  const org = useMemo(() => orgs.find((o) => o.id === orgId), [orgs, orgId]);
  const branch = useMemo(() => rawBranches.find((b) => b.id === branchId) ?? null, [rawBranches, branchId]);

  const users = useMemo(() => {
    return rawUsers.map((u) => {
      // La membresía de esta organización: el usuario puede pertenecer a otras.
      const membership = u.memberships.find((m) => m.organizationId === orgId);
      return {
        id: u.id,
        name: `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.email,
        email: u.email,
        roles: membership?.roleNames.join(', ') || 'Sin roles',
        status: MEMBERSHIP_STATUS_LABELS[membership?.status ?? ''] ?? {
          label: membership?.status ?? 'Sin membresía',
          variant: 'neutral' as BadgeVariant,
        },
        createdAt: u.createdAt,
      };
    });
  }, [rawUsers, orgId]);

  const closeDialog = () => {
    if (statusMutation.isPending) return;
    setPendingAction(null);
    setReason('');
    statusMutation.reset();
  };

  const submitStatusChange = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!pendingAction || statusMutation.isPending) return;
    const action = pendingAction;
    statusMutation.mutate(
      { branchId, action, reason: reason.trim() || undefined },
      {
        onSuccess: (result) => {
          setNotice(result.changed ? STATUS_ACTIONS[action].done : 'No había nada que cambiar.');
          setPendingAction(null);
          setReason('');
        },
      },
    );
  };

  if (loadingOrgs || loadingBranches) {
    return (
      <div className="flex items-center justify-center h-full p-8">
        <p className="text-sm font-mono text-muted-foreground">Cargando sucursal...</p>
      </div>
    );
  }

  if (!branch) {
    return (
      <div className="flex items-center justify-center h-full p-8">
        <p className="text-muted-foreground">Sucursal no encontrada</p>
      </div>
    );
  }

  const isActive = branch.status.toUpperCase() === 'ACTIVE';
  const statusAction: BranchStatusAction = isActive ? 'deactivate' : 'reactivate';
  const subtitle = [org?.name, branch.code, branch.city].filter(Boolean).join(' · ');

  return (
    <div className="flex flex-col h-full overflow-y-auto p-4 md:p-8 gap-6">
      {/* ── Header ── */}
      <div className="flex flex-col md:flex-row md:items-start gap-4">
        <div className="w-12 h-12 md:w-14 md:h-14 rounded-sm bg-primary/10 flex items-center justify-center text-primary shrink-0">
          {Icons.mapPin}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2 md:gap-3 mb-1">
            <h2 className="font-display text-xl md:text-2xl font-bold text-foreground">{branch.name}</h2>
            <Badge variant={isActive ? 'active' : 'inactive'}>
              {isActive ? 'Activa' : 'Inactiva'}
            </Badge>
          </div>
          {subtitle && <p className="text-sm text-muted font-mono">{subtitle}</p>}
        </div>
        <div className="flex gap-2 self-start md:self-center">
          {/* Una sucursal inactiva no admite altas: el backend rechaza asignarla. */}
          {isActive && (
            <button
              onClick={() => setIsCreateUserOpen(true)}
              className="h-9 px-4 bg-primary text-primary-foreground rounded-sm text-sm font-semibold flex items-center gap-1.5 hover:opacity-90"
            >
              {Icons.plus} Agregar usuario
            </button>
          )}
          {canChangeStatus && (
            <button
              type="button"
              onClick={() => {
                statusMutation.reset();
                setNotice(null);
                setPendingAction(statusAction);
              }}
              className="h-9 px-4 border border-border text-muted rounded-sm text-sm font-semibold hover:border-danger hover:text-danger transition-colors"
            >
              {STATUS_ACTIONS[statusAction].label}
            </button>
          )}
        </div>
      </div>

      {notice && (
        <p role="status" className="rounded-sm border border-border bg-background px-3 py-2 text-xs text-foreground">
          {notice}
        </p>
      )}

      {/* ── Contenido: 2 columnas en desktop ── */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* Columna izquierda (2/3): Usuarios */}
        <div className="md:col-span-2">
          <p className="text-[10px] font-mono uppercase tracking-widest text-muted mb-2">
            Usuarios asignados ({users.length})
          </p>

          {users.length === 0 ? (
            <div className="bg-surface border border-dashed border-border rounded-md py-16 flex flex-col items-center justify-center text-muted">
              <p className="text-sm">Sin usuarios asignados a esta sucursal</p>
              {isActive && (
                <button
                  onClick={() => setIsCreateUserOpen(true)}
                  className="mt-3 text-xs text-primary font-mono hover:underline"
                >
                  + Crear usuario
                </button>
              )}
            </div>
          ) : (
            <div className="bg-surface border border-border rounded-md overflow-hidden">
              {/* Tabla desktop */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr className="border-b border-border bg-background/50">
                      {['Usuario', 'Roles', 'Membresía', 'Registrado', ''].map((h) => (
                        <th key={h} className="text-left px-4 py-2.5 text-[10px] font-mono uppercase tracking-widest text-muted">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {users.map((user) => (
                      <tr
                        key={user.id}
                        onClick={() => router.push(`/users/${user.id}`)}
                        className="border-b border-border last:border-0 hover:bg-background cursor-pointer transition-colors group"
                      >
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2.5">
                            <Avatar name={user.name} size="sm" />
                            <div>
                              <p className="text-sm font-display font-semibold text-foreground">{user.name}</p>
                              <p className="text-[11px] font-mono text-muted">{user.email}</p>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-[11px] font-mono text-muted">{user.roles}</td>
                        <td className="px-4 py-3">
                          <Badge variant={user.status.variant}>{user.status.label}</Badge>
                        </td>
                        <td className="px-4 py-3 text-[11px] font-mono text-muted">
                          {formatDate(user.createdAt)}
                        </td>
                        <td className="px-4 py-3 text-muted opacity-0 group-hover:opacity-100 transition-opacity">
                          {Icons.chevronRight}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Tarjetas mobile */}
              <div className="md:hidden divide-y divide-border">
                {users.map((user) => (
                  <button
                    key={user.id}
                    onClick={() => router.push(`/users/${user.id}`)}
                    className="w-full flex items-center gap-3 px-4 py-3 hover:bg-background transition-colors text-left"
                  >
                    <Avatar name={user.name} size="sm" />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-display font-semibold text-foreground truncate">{user.name}</p>
                      <p className="text-[11px] font-mono text-muted truncate">{user.email}</p>
                      <div className="flex items-center gap-2 mt-1">
                        <Badge variant={user.status.variant}>{user.status.label}</Badge>
                        <span className="text-[10px] font-mono text-muted">{user.roles}</span>
                      </div>
                    </div>
                    <span className="text-muted">{Icons.chevronRight}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Columna derecha (1/3): Datos de la sucursal */}
        <div className="flex flex-col gap-4">
          <div className="bg-surface border border-border rounded-md p-5">
            <p className="text-[10px] font-mono uppercase tracking-widest text-muted mb-4">
              Datos de la sucursal
            </p>
            <div className="flex flex-col gap-3">
              <InfoRow icon={Icons.mapPin} label="Dirección" value={formatAddress(branch) ?? 'No registrada'} />
              <Separator />
              <InfoRow icon={Icons.phone} label="Teléfono" value={branch.phone || 'No registrado'} />
              <Separator />
              <InfoRow icon={Icons.mail} label="Correo" value={branch.email || 'No registrado'} />
              <Separator />
              <InfoRow icon={Icons.clock} label="Zona horaria" value={branch.timezone} />
              <Separator />
              <InfoRow icon={Icons.clock} label="Registrada" value={formatDate(branch.createdAt)} />
            </div>
          </div>
        </div>
      </div>

      {isCreateUserOpen && (
        <CreateUserDialog
          open={isCreateUserOpen}
          onClose={() => setIsCreateUserOpen(false)}
          initialAssignment={{ organizationId: orgId, branchIds: [branchId] }}
        />
      )}

      {pendingAction && (
        <Modal
          open
          onClose={closeDialog}
          maxWidth="max-w-md"
          eyebrow={org?.name}
          title={STATUS_ACTIONS[pendingAction].title}
          description={branch.name}
        >
          <form onSubmit={submitStatusChange} className="flex flex-col gap-4 px-6 py-5">
            <p className="text-sm text-muted-foreground">{STATUS_ACTIONS[pendingAction].explanation}</p>
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-foreground">Motivo (opcional)</span>
              <textarea
                value={reason}
                maxLength={500}
                rows={3}
                onChange={(event) => setReason(event.target.value)}
                className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                placeholder="Queda registrado en la auditoría"
              />
            </label>
            {statusMutation.error && (
              <p role="alert" className="rounded-sm bg-danger-subtle px-3 py-2 text-sm text-danger">
                {changeErrorMessage(statusMutation.error)}
              </p>
            )}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button type="button" variant="outline" disabled={statusMutation.isPending} onClick={closeDialog}>
                Cancelar
              </Button>
              <Button
                type="submit"
                variant={STATUS_ACTIONS[pendingAction].danger ? 'danger' : 'primary'}
                disabled={statusMutation.isPending}
              >
                {statusMutation.isPending ? 'Aplicando…' : STATUS_ACTIONS[pendingAction].label}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
