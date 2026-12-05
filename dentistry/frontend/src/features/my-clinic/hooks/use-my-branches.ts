"use client";

import { useQuery } from "@tanstack/react-query";
import { myBranchesOptions } from "@/features/my-clinic/api/query-options";

export function useMyBranches(enabled = true) {
  return useQuery({ ...myBranchesOptions(), enabled });
}
