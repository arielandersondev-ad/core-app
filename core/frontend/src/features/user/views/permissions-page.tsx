'use client';

import { useMemo, useState } from 'react';
import { useParams } from 'next/navigation';
import { isAxiosError } from 'axios';
import { Badge, Button, Card, Toggle } from '@/shared/components/ui';
import {
  useMembershipRoles,
  useReplaceMembershipRoles,
  useUsers,
} from '@/features/user/hooks/use-users';
import type {
  MembershipRetiredRole,
  MembershipRoleItem,
} from '@/features/user/types/membership-roles';

const ERROR_MESSAGES: Record<string, string> = {
  LAST_ORGANIZATION_OWNER: 'La organización debe conservar al menos un propietario activo.',
  ROLE_NOT_ASSIGNABLE: 'Solo Core puede asignar roles globales.',
  INVALID_ROLE: 'Uno de los roles ya no existe o no pertenece a la organización.',
  ROLE_ASSIGNMENT_FORBIDDEN: 'No tienes permisos para cambiar los roles de esta organización.',
  MEMBERSHIP_NOT_FOUND: 'El usuario ya no pertenece a esta organización.',
};

function errorMessage(error: unknown, fallback: string): string {
  if (isAxiosError(error)) {
    const data = error.response?.data as { code?: unknown } | undefined;
    if (typeof data?.code === 'string' && ERROR_MESSAGES[data.code]) {
      return ERROR_MESSAGES[data.code];
    }
    if (error.response?.status === 403) return ERROR_MESSAGES.ROLE_ASSIGNMENT_FORBIDDEN;
  }
  return fallback;
}

const RETIRED_REASONS: Record<MembershipRetiredRole['reason'], string> = {
  DELETED: 'rol eliminado',
  NOT_FOUND: 'el rol ya no existe',
  OTHER_ORGANIZATION: 'rol de otra organización',
};

const sameIds = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && [...a].sort().every((id, i) => id === [...b].sort()[i]);

function MembershipRolesCard({
  organizationId,
  organizationName,
  userId,
}: {
  organizationId: string;
  organizationName: string;
  userId: string;
}) {
  const query = useMembershipRoles(organizationId, userId);
  const mutation = useReplaceMembershipRoles();
  // Borrador local: null mientras no se toca nada, así siempre parte de lo guardado.
  const [draft, setDraft] = useState<string[] | null>(null);
  const [savedChanged, setSavedChanged] = useState<boolean | null>(null);

  const data = query.data;
  const savedIds = useMemo(() => data?.roles.map((role) => role.id) ?? [], [data]);
  const selected = draft ?? savedIds;

  const rows = useMemo(() => {
    if (!data) return [];
    const byId = new Map<string, MembershipRoleItem>();
    for (const role of data.assignableRoles) byId.set(role.id, role);
    // Roles asignados que quien edita no puede tocar (p. ej. globales asignados por Core).
    for (const role of data.roles) if (!byId.has(role.id)) byId.set(role.id, role);
    return [...byId.values()];
  }, [data]);

  if (query.isLoading) {
    return (
      <Card className="p-4">
        <p className="text-sm font-mono text-muted-foreground">Cargando roles de {organizationName}…</p>
      </Card>
    );
  }

  if (query.isError || !data) {
    return (
      <Card className="p-4 flex flex-col gap-3">
        <p className="text-sm font-semibold text-foreground">{organizationName}</p>
        <p className="text-sm text-danger">
          {errorMessage(query.error, 'No se pudieron cargar los roles.')}
        </p>
        <div>
          <Button variant="outline" onClick={() => query.refetch()}>Reintentar</Button>
        </div>
      </Card>
    );
  }

  const retired = data.retiredRoles ?? [];
  // Los vínculos retirados se limpian al guardar, aunque no cambie ningún rol visible.
  const edited = !sameIds(selected, savedIds);
  const dirty = edited || retired.length > 0;

  const toggle = (roleId: string, on: boolean) => {
    const next = on ? [...new Set([...selected, roleId])] : selected.filter((id) => id !== roleId);
    setDraft(next);
    setSavedChanged(null);
    mutation.reset();
  };

  const save = () => {
    mutation.mutate(
      { organizationId, userId, roleIds: selected },
      {
        onSuccess: (result) => {
          setDraft(null);
          setSavedChanged(result.changed);
        },
      },
    );
  };

  return (
    <Card className="p-4 flex flex-col gap-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-foreground">{organizationName}</p>
          <p className="text-[11px] font-mono text-muted-foreground">
            {savedIds.length === 0 ? 'Sin roles asignados' : `${savedIds.length} rol(es) asignado(s)`}
          </p>
        </div>
      </div>

      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">La organización no tiene roles creados.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {rows.map((role) => (
            <li key={role.id} className="flex items-center justify-between gap-4 py-3">
              <div className="min-w-0">
                <p className="text-sm text-foreground flex items-center gap-2">
                  {role.name}
                  {role.scope === 'GLOBAL' && <Badge>Global</Badge>}
                </p>
                <p className="text-[11px] font-mono text-muted-foreground truncate">
                  {role.description || role.code}
                  {!role.assignable && ' · solo Core puede cambiarlo'}
                </p>
              </div>
              <Toggle
                checked={selected.includes(role.id)}
                disabled={!role.assignable || mutation.isPending}
                onChange={(value) => toggle(role.id, value)}
              />
            </li>
          ))}
        </ul>
      )}

      {retired.length > 0 && (
        <div className="rounded-md border border-amber-500/40 bg-amber-500/5 p-3 flex flex-col gap-1.5">
          <p className="text-sm text-foreground">
            Vínculos con roles que ya no son válidos. No dan permisos y se retirarán al guardar:
          </p>
          <ul className="flex flex-col gap-0.5">
            {retired.map((role) => (
              <li key={role.id} className="text-[11px] font-mono text-muted-foreground">
                {role.name ?? role.code ?? role.id} · {RETIRED_REASONS[role.reason]}
              </li>
            ))}
          </ul>
        </div>
      )}

      {mutation.isError && (
        <p role="alert" className="text-sm text-danger">
          {errorMessage(mutation.error, 'No se pudieron guardar los roles. Inténtalo de nuevo.')}
        </p>
      )}
      {savedChanged !== null && !mutation.isError && (
        <p role="status" className="text-sm text-emerald-600 dark:text-emerald-400">
          {savedChanged
            ? 'Roles guardados. El usuario debe volver a iniciar sesión para usar los nuevos permisos en Dentistry (o esperar a que su sesión se renueve, en pocos minutos).'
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
        <Button onClick={save} disabled={!dirty || mutation.isPending}>
          {mutation.isPending ? 'Guardando…' : 'Guardar roles'}
        </Button>
      </div>
    </Card>
  );
}

export default function Permissions() {
  const params = useParams<{ id: string }>();
  const userId = params.id;

  const { data: users = [], isLoading, isError, refetch } = useUsers();
  const rawUser = useMemo(() => users.find((u) => u.id === userId), [users, userId]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-full p-8">
        <p className="text-sm font-mono text-muted-foreground">Cargando roles...</p>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="flex flex-col items-center justify-center h-full p-8 gap-3">
        <p className="text-muted-foreground">No se pudo cargar el usuario.</p>
        <Button variant="outline" onClick={() => refetch()}>Reintentar</Button>
      </div>
    );
  }

  if (!rawUser) {
    return (
      <div className="flex items-center justify-center h-full p-8">
        <p className="text-muted-foreground">Usuario no encontrado</p>
      </div>
    );
  }

  const name = `${rawUser.firstName || ''} ${rawUser.lastName || ''}`.trim() || rawUser.email;

  return (
    <div className="flex flex-col h-full overflow-y-auto p-4 md:p-8 max-w-4xl mx-auto w-full gap-5">
      <p className="text-sm text-muted-foreground">
        Roles de <strong className="text-foreground">{name}</strong> en cada organización. Los
        permisos del usuario son los de sus roles.
      </p>

      {rawUser.memberships.length === 0 ? (
        <Card className="p-4">
          <p className="text-sm text-muted-foreground">El usuario no pertenece a ninguna organización.</p>
        </Card>
      ) : (
        <div className="flex flex-col gap-3">
          {rawUser.memberships.map((membership) => (
            <MembershipRolesCard
              key={membership.organizationId}
              organizationId={membership.organizationId}
              organizationName={membership.organizationName}
              userId={rawUser.id}
            />
          ))}
        </div>
      )}
    </div>
  );
}
