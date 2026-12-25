import ResetPassword from '@/features/user/views/change-password-page';
import { SessionUnavailable } from "@/infrastructure/auth/session-unavailable";
import { getCurrentSession } from '@/features/auth/services/current-session.service';
import { USER_PERMISSIONS } from '@/features/user/api/permissions';

export default async function ChangePasswordPage() {
  const session = await getCurrentSession();
  if (session === undefined) return <SessionUnavailable />;
  return (
    <ResetPassword
      currentUserId={session?.userId ?? null}
      canResetPassword={session?.permissions.includes(USER_PERMISSIONS.passwordReset) ?? false}
    />
  );
}
