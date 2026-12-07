'use client';

import Link from 'next/link';
import { Badge, Card } from '@/shared/components/ui';
import { useMembershipRoles } from '@/features/user/hooks/use-users';
import type { MembershipRoleItem } from '@/features/user/types/membership-roles';
import { useRolePermissions } from '@/features/role/hooks/use-permissions';
import { apiErrorMessage } from '@/infrastructure/http/api-error';

type Membership = {
  organizationId: string;
  organizationName: string;
};

/** Permisos efectivos de un rol, agrupados como los devuelve Core. Solo lectura. */
function RolePermissions({ role }: { role: MembershipRoleItem }) {
  const query = useRolePermissions(role.id);
  const groups = (query.data ?? []).filter((group) => group.permissions.length > 0);

  return (
    <div className="rounded-md border border-border/60 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm font-display font-semibold text-foreground">{role.name}</p>
        {role.scope === 'GLOBAL' && <Badge variant="neutral">Global</Badge>}
      </div>
      {role.description && (
        <p className="mt-1 text-xs text-muted-foreground">{role.description}</p>
      )}

      <div className="mt-3">
        {query.isLoading && (
          <p className="text-xs font-mono text-muted-foreground">Cargando permisos...</p>
        )}
        {query.isError && (
          <div className="flex items-center gap-3">
            <p className="text-xs text-destructive">
              {apiErrorMessage(query.error, 'No se pudieron cargar los permisos de este rol.')}
            </p>
            <button
              type="button"
              onClick={() => query.refetch()}
              className="text-xs font-semibold text-primary hover:underline"
            >
              Reintentar
            </button>
          </div>
        )}
        {query.isSuccess && groups.length === 0 && (
          <p className="text-xs text-muted-foreground">Este rol no concede permisos.</p>
        )}
        {groups.length > 0 && (
          <dl className="space-y-2">
            {groups.map((group) => (
              <div key={group.key}>
                <dt className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
                  {group.key}
                </dt>
                <dd className="mt-1 flex flex-wrap gap-1.5">
                  {group.permissions.map((permission) => (
                    <span
                      key={permission.id}
                      title={permission.code}
                      className="rounded-sm bg-muted px-2 py-0.5 text-[11px] text-foreground"
                    >
                      {permission.name}
                    </span>
                  ))}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </div>
  );
}

function MembershipAccessCard({
  membership,
  userId,
}: {
  membership: Membership;
  userId: string;
}) {
  const query = useMembershipRoles(membership.organizationId, userId);
  const roles = query.data?.roles ?? [];

  return (
    <Card className="p-4">
      <h3 className="text-sm font-display font-semibold text-foreground">
        {membership.organizationName}
      </h3>
      <div className="mt-3 space-y-3">
        {query.isLoading && (
          <p className="text-xs font-mono text-muted-foreground">Cargando roles...</p>
        )}
        {query.isError && (
          <div className="flex items-center gap-3">
            <p className="text-xs text-destructive">
              {apiErrorMessage(query.error, 'No se pudieron cargar los roles.')}
            </p>
            <button
              type="button"
              onClick={() => query.refetch()}
              className="text-xs font-semibold text-primary hover:underline"
            >
              Reintentar
            </button>
          </div>
        )}
        {query.isSuccess && roles.length === 0 && (
          <p className="text-xs text-muted-foreground">Sin roles en esta organización.</p>
        )}
        {roles.map((role) => (
          <RolePermissions key={role.id} role={role} />
        ))}
      </div>
    </Card>
  );
}

/**
 * Vista de solo lectura: los permisos de un usuario son los de sus roles.
 * Para cambiarlos se gestionan los roles en /users/:id/permissions.
 */
export function UserAccessSummary({
  userId,
  memberships,
}: {
  userId: string;
  memberships: Membership[];
}) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Los permisos se obtienen de los roles asignados en cada organización.
        </p>
        <Link
          href={`/users/${userId}/permissions`}
          className="inline-flex h-9 items-center rounded-sm bg-primary px-5 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90"
        >
          Gestionar roles
        </Link>
      </div>

      {memberships.length === 0 ? (
        <Card className="p-4">
          <p className="text-sm text-muted-foreground">
            El usuario no pertenece a ninguna organización.
          </p>
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {memberships.map((membership) => (
            <MembershipAccessCard
              key={membership.organizationId}
              membership={membership}
              userId={userId}
            />
          ))}
        </div>
      )}
    </div>
  );
}
