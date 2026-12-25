import UserDetail from '@/features/user/views/user-detail-page';
import { SessionUnavailable } from "@/infrastructure/auth/session-unavailable";
import { getCurrentSession } from '@/features/auth/services/current-session.service';
import { USER_PERMISSIONS } from '@/features/user/api/permissions';

export default async function UserDetailPage() {
  const session = await getCurrentSession();
  if (session === undefined) return <SessionUnavailable />;
  return (
    <UserDetail
      canResetPassword={session?.permissions.includes(USER_PERMISSIONS.passwordReset) ?? false}
      canManageMemberships={session?.permissions.includes(USER_PERMISSIONS.update) ?? false}
      currentUserId={session?.userId ?? null}
    />
  );
}
