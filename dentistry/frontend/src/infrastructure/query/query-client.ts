import { QueryClient } from "@tanstack/react-query";
import { shouldRetryQuery } from "@/shared/plan/module-not-in-plan";

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        retry: shouldRetryQuery,
        refetchOnWindowFocus: false,
      },
    },
  });
}
