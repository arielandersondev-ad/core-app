import BranchDetail from '@/features/organization/views/branch-detail-page';
import { SessionUnavailable } from "@/infrastructure/auth/session-unavailable";
import { getCurrentSession } from '@/features/auth/services/current-session.service';
import { ORGANIZATION_PERMISSIONS } from '@/features/organization/api/permissions';

export default async function BranchDetailPage() {
  const session = await getCurrentSession();
  if (session === undefined) return <SessionUnavailable />;
  return (
    <BranchDetail
      canChangeStatus={session?.permissions.includes(ORGANIZATION_PERMISSIONS.branchUpdate) ?? false}
    />
  );
}
