'use client';

import { useMemo } from 'react';
import { Avatar, Badge, Card } from '@/shared/components/ui';
import { useOrganizations } from '@/features/organization/hooks/use-organizations';
import { useMembershipRoles } from '@/features/user/hooks/use-users';

export type SettingsProfile = {
  userId: string;
  email: string;
  firstName: string;
  lastName: string;
  organizationId: string | null;
  /** Con `users:update` se pueden leer los roles de la membresía. */
  canReadRoles: boolean;
};

/** Usuario real de la sesión: nombre, correo, organización y roles si se pueden leer. */
export function ProfileCard({ profile }: { profile: SettingsProfile | null }) {
  const organizations = useOrganizations();
  const roles = useMembershipRoles(
    profile?.canReadRoles && profile.organizationId ? profile.organizationId : '',
    profile?.canReadRoles ? profile.userId : '',
  );

  const organizationName = useMemo(
    () => organizations.data?.find((item) => item.id === profile?.organizationId)?.name ?? null,
    [organizations.data, profile?.organizationId],
  );

  if (!profile) {
    return (
      <Card className="p-4 md:p-6">
        <p className="text-sm text-muted-foreground">No se pudo cargar el perfil de la sesión.</p>
      </Card>
    );
  }

  const name = `${profile.firstName} ${profile.lastName}`.trim() || profile.email;
  const roleNames = roles.data?.roles.map((role) => role.name) ?? [];

  return (
    <Card className="p-4 md:p-6 flex flex-col md:flex-row items-center md:items-start gap-4 md:gap-5">
      <Avatar name={name} size="lg" />
      <div className="flex-1 min-w-0 text-center md:text-left">
        <p className="font-display text-lg md:text-xl font-bold text-foreground truncate">{name}</p>
        <p className="text-[11px] md:text-sm font-mono text-muted-foreground truncate">{profile.email}</p>
        {organizationName && (
          <p className="mt-1 text-[11px] font-mono text-muted">{organizationName}</p>
        )}
        {roleNames.length > 0 && (
          <div className="mt-2 flex flex-wrap justify-center md:justify-start gap-1.5">
            {roleNames.map((role) => (
              <Badge key={role} variant="role">{role}</Badge>
            ))}
          </div>
        )}
      </div>
    </Card>
  );
}
