import Settings from '@/features/settings/views/settings-page';
import { SessionUnavailable } from "@/infrastructure/auth/session-unavailable";
import { getCurrentSession } from '@/features/auth/services/current-session.service';
import packageJson from '../../../../package.json';

export default async function SettingsPage() {
  const session = await getCurrentSession();
  if (session === undefined) return <SessionUnavailable />;
  return (
    <Settings
      profile={
        session
          ? {
              userId: session.userId,
              email: session.email,
              firstName: session.firstName,
              lastName: session.lastName,
              organizationId: session.organizationId,
              canReadRoles: session.permissions.includes('users:update'),
            }
          : null
      }
      version={packageJson.version}
    />
  );
}
