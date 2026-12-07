import ResetPassword from '@/features/user/views/change-password-page';
import { getCurrentSession } from '@/features/auth/services/current-session.service';
import { USER_PERMISSIONS } from '@/features/user/api/permissions';

export default async function ChangePasswordPage() {
  const session = await getCurrentSession();
  return (
    <ResetPassword
      currentUserId={session?.userId ?? null}
      canResetPassword={session?.permissions.includes(USER_PERMISSIONS.passwordReset) ?? false}
    />
  );
}
