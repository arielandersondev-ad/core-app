'use client';

import { Skeleton } from "@app/ui/skeleton";
import { Icon } from "@app/ui/icons";
import { useMemo, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import {
  Avatar,
  Badge,
  Button,
  Card,
  Separator,
  Icons,
  SectionHeader,
} from '@/shared/components/ui';
import { useUser } from '@/features/user/hooks/use-users';
import { UserAccessSummary } from '@/features/user/components/user-access-summary';
import { MembershipStatusPanel } from '@/features/user/components/membership-status-panel';
import { MembershipBranchesCard } from '@/features/user/components/membership-branches-card';
import {
  formatDate,
} from '@/shared/utils/format';
import { apiErrorMessage } from '@/infrastructure/http/api-error';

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
  /** La sesión tiene `users:update`: suspender, reactivar y dar de baja (HAG-130). */
  canManageMemberships: boolean;
  /** Usuario de la sesión; null si no se pudo leer. */
  currentUserId: string | null;
};

export default function UserDetail({ canResetPassword, canManageMemberships, currentUserId }: UserDetailProps) {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const userId = params.id;

  const { data: rawUser, isLoading: loadingUsers, isError, error: userError, refetch } = useUser(userId);

  const user = useMemo(() => {
    if (!rawUser) return null;
    const primaryMembership = rawUser.memberships?.[0];
    return {
      id: rawUser.id,
      name: `${rawUser.firstName || ''} ${rawUser.lastName || ''}`.trim() || rawUser.email,
      email: rawUser.email,
      // Roles, organización y sucursales salen de su primera membresía vigente; el resto se
      // ve en «Membresías».
      roles: primaryMembership?.roleNames.join(', ') || 'Sin roles',
      organizationName: primaryMembership?.organizationName ?? 'Sin organización',
      branchNames: primaryMembership?.branchNames.join(', ') || 'Sin sucursales',
      status: rawUser.status.toLowerCase() === 'active' ? 'active' : 'inactive',
      createdAt: rawUser.createdAt,
    };
  }, [rawUser]);

  const [tab, setTab] = useState<Tab>('info');

  if (loadingUsers) {
    return (
      <div className="flex items-center justify-center h-full p-8">
        <Skeleton layout="card" message="Cargando usuario..." />
      </div>
    );
  }

  if (isError) {
    return (
      <div className="flex flex-col items-center justify-center h-full p-8 gap-3">
        <p className="text-muted-foreground">{apiErrorMessage(userError, 'No se pudo cargar el usuario.')}</p>
        <Button variant="outline" onClick={() => refetch()}>Reintentar</Button>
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
  // Estado global de la cuenta; el de cada organización está en «Membresías».
  const statusLabel = user.status === 'active' ? 'Cuenta activa' : 'Cuenta inactiva';

  return (
    <div className="flex flex-col h-full overflow-y-auto p-4 md:p-8 gap-6">
      {/* Profile header */}
      <div className="flex flex-col md:flex-row md:items-start gap-4">
        <Avatar name={user.name} size="lg" />
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2 md:gap-3 mb-1">
            <h2 className="ui-title truncate">
              {user.name}
            </h2>
            <Badge variant={statusVariant}>{statusLabel}</Badge>
            <Badge variant="role">{user.roles}</Badge>
          </div>
          <p className="text-sm font-mono text-muted">{user.email}</p>
          <p className="text-[11px] font-mono text-muted mt-1">
            {user.organizationName} · {user.branchNames} · Registrado {formatDate(user.createdAt)}
          </p>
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
                  { label: 'Organización', value: user.organizationName },
                  { label: 'Sucursales', value: user.branchNames },
                  { label: 'Roles', value: user.roles },
                  { label: 'Estado', value: user.status === 'active' ? 'Activa' : 'Inactiva' },
                  // No hay registro del último acceso: se muestra el correo en su lugar.
                  { label: 'Correo', value: user.email },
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

            <MembershipStatusPanel
              userId={user.id}
              userName={user.name}
              memberships={rawUser?.memberships ?? []}
              canManage={canManageMemberships}
              isSelf={currentUserId !== null && currentUserId.toLowerCase() === user.id.toLowerCase()}
            />

            {/* Sucursales por membresía (HAG-144): con users:update y nunca sobre la cuenta propia. */}
            {canManageMemberships &&
              !(currentUserId !== null && currentUserId.toLowerCase() === user.id.toLowerCase()) &&
              (rawUser?.memberships ?? []).map((membership) => (
                <MembershipBranchesCard key={membership.membershipId} userId={user.id} membership={membership} />
              ))}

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
                      icon={<Icon name="key" />}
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
                    icon={<Icon name="key" />}
                    label="Restablecer contraseña"
                    description="Contraseña temporal y cierre de sesiones"
                    onClick={() => router.push(`/users/${userId}/change-password`)}
                  />
                </>
              )}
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
