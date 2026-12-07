'use client';

import { useMemo, useState } from 'react';
import { isAxiosError } from 'axios';
import { Badge, Button, Card } from '@/shared/components/ui';
import { useBranches } from '@/features/organization/hooks/use-organizations';
import { useReplaceMembershipBranches } from '@/features/user/hooks/use-users';
import type { UserListItem } from '@/features/user/types/user-list';
import { TOO_MANY_REQUESTS_MESSAGE } from '@/infrastructure/http/rate-limit';

type Membership = UserListItem['memberships'][number];

const ERROR_MESSAGES: Record<string, string> = {
  BRANCH_REQUIRED: 'Marca al menos una sucursal activa.',
  INVALID_BRANCH: 'Alguna sucursal ya no existe o no pertenece a la organización. Recarga la página.',
  BRANCH_INACTIVE: 'No se puede asignar una sucursal inactiva.',
  MEMBERSHIP_NOT_FOUND: 'El usuario ya no pertenece a esta organización.',
  MEMBERSHIP_CHANGE_SELF: 'No puedes cambiar las sucursales de tu propia membresía.',
  MEMBERSHIP_CHANGE_FORBIDDEN:
    'Para cambiar el acceso de un administrador de Core necesitas además permiso para editar roles.',
};

function saveErrorMessage(error: unknown): string {
  if (isAxiosError(error)) {
    const data = error.response?.data as { code?: unknown } | undefined;
    if (typeof data?.code === 'string' && ERROR_MESSAGES[data.code]) return ERROR_MESSAGES[data.code];
    const status = error.response?.status;
    if (status === 401) return 'Tu sesión expiró. Vuelve a iniciar sesión.';
    if (status === 403) return 'No tienes permiso para cambiar las sucursales de los usuarios.';
    if (status === 429) return TOO_MANY_REQUESTS_MESSAGE;
  }
  return 'No se pudieron guardar las sucursales. Inténtalo de nuevo.';
}

const sameIds = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((id) => b.includes(id));

/**
 * Sucursales asignadas a una membresía con casillas para cambiarlas (HAG-144). Se ofrecen
 * las activas de la organización; una inactiva solo aparece si ya estaba asignada y se puede
 * conservar o quitar, pero no volver a marcar.
 */
export function MembershipBranchesCard({
  userId,
  membership,
}: {
  userId: string;
  membership: Membership;
}) {
  const { organizationId, organizationName } = membership;
  const branchesQuery = useBranches(organizationId);
  const mutation = useReplaceMembershipBranches();
  const savedIds = useMemo(() => membership.branchIds.map((id) => id.toLowerCase()), [membership.branchIds]);
  // Borrador local: null mientras no se toca nada, así siempre parte de lo guardado.
  const [draft, setDraft] = useState<string[] | null>(null);
  const [savedChanged, setSavedChanged] = useState<boolean | null>(null);
  const selected = draft ?? savedIds;

  const rows = useMemo(
    () =>
      (branchesQuery.data ?? [])
        .map((branch) => ({ ...branch, id: branch.id.toLowerCase(), active: branch.status.toUpperCase() === 'ACTIVE' }))
        .filter((branch) => branch.active || savedIds.includes(branch.id)),
    [branchesQuery.data, savedIds],
  );

  const toggle = (branchId: string, on: boolean) => {
    setDraft(on ? [...new Set([...selected, branchId])] : selected.filter((id) => id !== branchId));
    setSavedChanged(null);
    mutation.reset();
  };

  const save = () => {
    mutation.mutate(
      { userId, organizationId, branchIds: selected },
      {
        onSuccess: (result) => {
          setDraft(null);
          setSavedChanged(result.changed);
        },
      },
    );
  };

  const edited = !sameIds(selected, savedIds);

  return (
    <Card className="p-4 flex flex-col gap-4">
      <div>
        <p className="text-sm font-semibold text-foreground">Sucursales · {organizationName}</p>
        <p className="text-[11px] font-mono text-muted-foreground">
          {savedIds.length === 0 ? 'Sin sucursales asignadas' : `${savedIds.length} sucursal(es) asignada(s)`}
        </p>
      </div>

      {branchesQuery.isLoading ? (
        <p className="text-sm font-mono text-muted-foreground">Cargando sucursales…</p>
      ) : branchesQuery.isError ? (
        <div className="flex flex-col gap-2">
          <p className="text-sm text-danger">No se pudieron cargar las sucursales de la organización.</p>
          <div>
            <Button variant="outline" onClick={() => branchesQuery.refetch()}>Reintentar</Button>
          </div>
        </div>
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">La organización no tiene sucursales activas.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {rows.map((branch) => {
            const checked = selected.includes(branch.id);
            return (
              <li key={branch.id}>
                <label className="flex items-center gap-3 py-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={checked}
                    // Una inactiva ya quitada no se puede volver a marcar: el backend la rechaza.
                    disabled={mutation.isPending || (!branch.active && !checked)}
                    onChange={(event) => toggle(branch.id, event.target.checked)}
                  />
                  <span className="text-sm text-foreground">{branch.name}</span>
                  {branch.code && <span className="text-[11px] font-mono text-muted-foreground">{branch.code}</span>}
                  {!branch.active && <Badge variant="inactive">inactiva</Badge>}
                </label>
              </li>
            );
          })}
        </ul>
      )}

      {mutation.isError && (
        <p role="alert" className="text-sm text-danger">{saveErrorMessage(mutation.error)}</p>
      )}
      {savedChanged !== null && !mutation.isError && (
        <p role="status" className="text-sm text-emerald-600 dark:text-emerald-400">
          {savedChanged
            ? 'Sucursales guardadas. Dentistry las usará en el próximo inicio de sesión o al renovarse la sesión (hasta 30 minutos).'
            : 'No había cambios que guardar.'}
        </p>
      )}

      <div className="flex justify-end gap-3">
        {edited && (
          <Button
            variant="outline"
            disabled={mutation.isPending}
            onClick={() => { setDraft(null); mutation.reset(); }}
          >
            Descartar
          </Button>
        )}
        <Button onClick={save} disabled={!edited || mutation.isPending}>
          {mutation.isPending ? 'Guardando…' : 'Guardar sucursales'}
        </Button>
      </div>
    </Card>
  );
}
