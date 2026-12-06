'use client';

import { useMemo, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import {
  Avatar,
  Badge,
  Card,
  Separator,
  Icons,
  SectionHeader,
} from '@/shared/components/ui';
import { useUsers } from '@/features/user/hooks/use-users';
import { useOrganizations } from '@/features/organization/hooks/use-organizations';
import { UserAccessSummary } from '@/features/user/components/user-access-summary';
import {
  roleLabels,
  formatDate,
  timeAgo,
} from '@/shared/utils/format';

type Tab = 'info' | 'permisos';

function ActionRow({
  icon,
  label,
  description,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  description: string;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className="w-full flex items-center gap-3 px-4 py-4 active:bg-muted text-left"
    >
      <span className="text-muted-foreground shrink-0">{icon}</span>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-display font-semibold text-foreground">{label}</p>
        <p className="text-[11px] text-muted-foreground truncate">{description}</p>
      </div>
      <span className="text-muted-foreground shrink-0">{Icons.chevronRight}</span>
    </button>
  );
}

type UserDetailProps = {
  /** La sesión tiene `users:password:reset`: solo decide si se muestra la acción. */
  canResetPassword: boolean;
};

export default function UserDetail({ canResetPassword }: UserDetailProps) {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const userId = params.id;

  const { data: rawUsers = [], isLoading: loadingUsers } = useUsers();
  const { data: rawOrgs = [] } = useOrganizations();

  const rawUser = useMemo(() => rawUsers.find((u) => u.id === userId), [rawUsers, userId]);

  const user = useMemo(() => {
    if (!rawUser) return null;
    const primaryMembership = rawUser.memberships?.[0];
    return {
      id: rawUser.id,
      name: `${rawUser.firstName || ''} ${rawUser.lastName || ''}`.trim() || rawUser.email,
      email: rawUser.email,
      role: (primaryMembership?.roleNames?.[0] || 'operator').toLowerCase(),
      orgId: primaryMembership?.organizationId,
      branchName: primaryMembership?.branchNames?.[0] || 'Sin asignar',
      status: rawUser.status.toLowerCase() === 'active' ? 'active' : 'inactive',
      lastLogin: rawUser.createdAt,
      createdAt: rawUser.createdAt,
    };
  }, [rawUser]);

  const org = useMemo(() => {
    if (!user?.orgId) return null;
    return rawOrgs.find((o) => o.id === user.orgId);
  }, [rawOrgs, user]);

  const [tab, setTab] = useState<Tab>('info');

  if (loadingUsers) {
    return (
      <div className="flex items-center justify-center h-full p-8">
        <p className="text-sm font-mono text-muted-foreground">Cargando usuario...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex items-center justify-center h-full p-8">
        <p className="text-muted-foreground">Usuario no encontrado</p>
      </div>
    );
  }

  const statusVariant = user.status === 'active' ? 'active' : 'inactive';
  const statusLabel = user.status === 'active' ? 'Activo' : 'Inactivo';


  return (
    <div className="flex flex-col h-full overflow-y-auto p-4 md:p-8 gap-6">
      {/* Profile header */}
      <div className="flex flex-col md:flex-row md:items-start gap-4">
        <Avatar name={user.name} size="lg" />
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2 md:gap-3 mb-1">
            <h2 className="font-display text-xl md:text-2xl font-bold text-foreground truncate">
              {user.name}
            </h2>
            <Badge variant={statusVariant}>{statusLabel}</Badge>
            <Badge variant="role">{roleLabels[user.role] || user.role}</Badge>
          </div>
          <p className="text-sm font-mono text-muted">{user.email}</p>
          <p className="text-[11px] font-mono text-muted mt-1">
            {org?.name || 'Organización'}
            {user.branchName ? ` · ${user.branchName}` : ''} · Registrado {formatDate(user.createdAt)}
          </p>
        </div>
        <div className="flex gap-2 self-start md:self-center">
          {user.status === 'active' ? (
            <button className="h-9 px-4 border border-danger text-danger rounded-sm text-sm font-display font-semibold hover:bg-red-50 dark:hover:bg-red-950/20 transition-colors">
              Suspender
            </button>
          ) : (
            <button className="h-9 px-4 border border-emerald-600 text-emerald-700 dark:text-emerald-400 rounded-sm text-sm font-display font-semibold hover:bg-emerald-50 dark:hover:bg-emerald-950/20 transition-colors">
              Reactivar
            </button>
          )}
        </div>
      </div>

      {/* Tabs (solo desktop) */}
      <div className="hidden md:flex gap-0 border-b border-border">
        {(
          [
            { key: 'info', label: 'Información' },
            { key: 'permisos', label: 'Permisos' },
          ] as { key: Tab; label: string }[]
        ).map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`px-5 py-2.5 text-sm font-display font-semibold border-b-2 transition-colors -mb-px ${
              tab === t.key
                ? 'border-primary text-primary'
                : 'border-transparent text-muted hover:text-foreground'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Contenido de la pestaña */}
      {tab === 'info' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {/* Columna izquierda (2/3 en desktop): Información detallada + secciones */}
          <div className="md:col-span-2 flex flex-col gap-6">
            <Card className="p-0 overflow-hidden">
              <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-border">
                {[
                  { label: 'Organización', value: org?.name ?? '—' },
                  { label: 'Sucursal', value: user.branchName },
                  { label: 'Rol', value: roleLabels[user.role] || user.role },
                  { label: 'Estado', value: user.status },
                  { label: 'Último acceso', value: timeAgo(user.lastLogin) },
                  { label: 'Fecha de registro', value: formatDate(user.createdAt) },
                ].map((item, i) => (
                  <div
                    key={item.label}
                    className={`px-5 py-4 ${
                      i % 2 === 0 && i < 5 ? 'md:border-r border-border' : ''
                    } ${i < 4 ? 'border-b border-border' : ''} ${
                      i >= 2 && i < 4 ? 'md:border-b border-border' : ''
                    }`}
                  >
                    <p className="text-[10px] font-mono uppercase tracking-widest text-muted mb-1">
                      {item.label}
                    </p>
                    <p className="text-sm font-display font-semibold text-foreground">{item.value}</p>
                  </div>
                ))}
              </div>
            </Card>

            {/* Acciones de cuenta (mobile) */}
            <div className="md:hidden">
              <SectionHeader>Gestión de cuenta</SectionHeader>
              <Card className="overflow-hidden">
                <ActionRow
                  icon={Icons.mail}
                  label="Cambiar correo electrónico"
                  description={user.email}
                  onClick={() => router.push(`/users/${userId}/change-email`)}
                />
                {canResetPassword && (
                  <>
                    <Separator />
                    <ActionRow
                      icon={Icons.lock}
                      label="Restablecer contraseña"
                      description="Contraseña temporal y cierre de sesiones"
                      onClick={() => router.push(`/users/${userId}/change-password`)}
                    />
                  </>
                )}
                <Separator />
                <ActionRow
                  icon={Icons.shield}
                  label="Roles del usuario"
                  description="Roles asignados en cada organización"
                  onClick={() => router.push(`/users/${userId}/permissions`)}
                />
              </Card>
            </div>

            {/* Zona de riesgo (mobile) */}
            <div className="md:hidden">
              <SectionHeader>Zona de riesgo</SectionHeader>
              <Card className="overflow-hidden">
                {user.status === 'active' ? (
                  <button className="w-full flex items-center gap-3 px-4 py-4 active:opacity-70 text-left">
                    <span className="text-danger">{Icons.alertTriangle}</span>
                    <div>
                      <p className="text-sm font-display font-semibold text-danger">Suspender cuenta</p>
                      <p className="text-[11px] text-muted-foreground">
                        El usuario pierde acceso inmediatamente
                      </p>
                    </div>
                  </button>
                ) : (
                  <button className="w-full flex items-center gap-3 px-4 py-4 active:opacity-70 text-left">
                    <span className="text-emerald-600">{Icons.check}</span>
                    <div>
                      <p className="text-sm font-display font-semibold text-emerald-700 dark:text-emerald-400">
                        Reactivar cuenta
                      </p>
                      <p className="text-[11px] text-muted-foreground">Restaurar acceso al sistema</p>
                    </div>
                  </button>
                )}
                <Separator />
                <button className="w-full flex items-center gap-3 px-4 py-4 active:opacity-70 text-left">
                  <span className="text-danger">{Icons.alertTriangle}</span>
                  <div>
                    <p className="text-sm font-display font-semibold text-danger">Eliminar usuario</p>
                    <p className="text-[11px] text-muted-foreground">Esta acción no se puede deshacer</p>
                  </div>
                </button>
              </Card>
            </div>
          </div>

          {/* Columna derecha (1/3 en desktop): Acciones de cuenta */}
          <div className="hidden md:flex flex-col gap-4">
            <Card className="p-5">
              <p className="text-[10px] font-mono uppercase tracking-widest text-muted mb-3">
                Gestión de cuenta
              </p>
              <ActionRow
                icon={Icons.mail}
                label="Cambiar correo"
                description={user.email}
                onClick={() => router.push(`/users/${userId}/change-email`)}
              />
              {canResetPassword && (
                <>
                  <Separator />
                  <ActionRow
                    icon={Icons.lock}
                    label="Restablecer contraseña"
                    description="Contraseña temporal y cierre de sesiones"
                    onClick={() => router.push(`/users/${userId}/change-password`)}
                  />
                </>
              )}
            </Card>

            <Card className="p-5">
              <p className="text-[10px] font-mono uppercase tracking-widest text-danger mb-3">
                Zona de riesgo
              </p>
              <div className="flex flex-col gap-2">
                {user.status === 'active' ? (
                  <button className="w-full h-9 px-4 border border-danger text-danger rounded-sm text-sm font-semibold hover:bg-red-50 dark:hover:bg-red-950/20 transition-colors">
                    Suspender
                  </button>
                ) : (
                  <button className="w-full h-9 px-4 border border-emerald-600 text-emerald-700 dark:text-emerald-400 rounded-sm text-sm font-semibold hover:bg-emerald-50 dark:hover:bg-emerald-950/20 transition-colors">
                    Reactivar
                  </button>
                )}
                <button className="w-full h-9 px-4 border border-border text-muted rounded-sm text-sm font-semibold hover:border-danger hover:text-danger transition-colors">
                  Eliminar usuario
                </button>
              </div>
            </Card>
          </div>
        </div>
      )}

      {tab === 'permisos' && (
        <UserAccessSummary
          userId={user.id}
          memberships={(rawUser?.memberships ?? []).map((membership) => ({
            organizationId: membership.organizationId,
            organizationName: membership.organizationName,
          }))}
        />
      )}
    </div>
  );
}
