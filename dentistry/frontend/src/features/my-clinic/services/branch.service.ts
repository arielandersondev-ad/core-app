import { MY_CLINIC_ENDPOINTS } from "@/features/my-clinic/api/endpoints";
import type { MyBranchesDto } from "@/features/my-clinic/types/branch";
import { requestJson } from "@/infrastructure/http/request-json";

export function fetchMyBranches(signal?: AbortSignal): Promise<MyBranchesDto> {
  return requestJson(MY_CLINIC_ENDPOINTS.branches, { signal });
}
