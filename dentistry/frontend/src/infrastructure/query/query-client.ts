import { QueryClient } from "@tanstack/react-query";
import { isUnavailable, shouldRetryQuery } from "@/shared/plan/module-not-in-plan";

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      mutations: { retry: false },
      queries: {
        staleTime: 30_000,
        retry: shouldRetryQuery,
        refetchOnWindowFocus: (query) => query.options.retry !== false && isUnavailable(query.state.error),
        refetchOnReconnect: (query) => !query.state.error || (query.options.retry !== false && isUnavailable(query.state.error)),
      },
    },
  });
}
