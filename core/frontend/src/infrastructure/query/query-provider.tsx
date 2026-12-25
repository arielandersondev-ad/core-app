'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { isAxiosError } from 'axios';

export function isUnavailable(error: unknown) {
  return isAxiosError(error) && error.code !== 'ERR_CANCELED' &&
    (!error.response || error.response.status === 408 || error.response.status >= 500);
}

export function QueryProvider({ children }: { children: ReactNode }) {
  const [client] = useState(() => new QueryClient({
    defaultOptions: {
      mutations: { retry: false },
      queries: {
        staleTime: 30_000,
        retry: (failureCount, error) =>
          failureCount < 1 && isUnavailable(error),
        refetchOnWindowFocus: (query) => query.options.retry !== false && isUnavailable(query.state.error),
        refetchOnReconnect: (query) => !query.state.error || (query.options.retry !== false && isUnavailable(query.state.error)),
      },
    },
  }));

  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
