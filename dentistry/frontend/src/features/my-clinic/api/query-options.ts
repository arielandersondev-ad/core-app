import { queryOptions } from "@tanstack/react-query";
import { fetchMyBranches } from "@/features/my-clinic/services/branch.service";

export const myClinicQueryKeys = {
  branches: ["my-clinic", "branches"] as const,
};

export function myBranchesOptions() {
  return queryOptions({
    queryKey: myClinicQueryKeys.branches,
    queryFn: ({ signal }) => fetchMyBranches(signal),
  });
}
