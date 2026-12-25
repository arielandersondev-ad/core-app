'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, useSyncExternalStore, type ReactNode } from 'react';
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

  return (
    <QueryClientProvider client={client}>
      <QueryNotice client={client} />
      {children}
    </QueryClientProvider>
  );
}

function QueryNotice({ client }: { client: QueryClient }) {
  const cache = client.getQueryCache();
  const failed = useSyncExternalStore(
    (notify) => cache.subscribe(notify),
    () => cache.findAll({ type: "active" }).some((query) => isUnavailable(query.state.error)),
    () => false,
  );
  if (!failed) return null;
  function retry() {
    void client.refetchQueries({
      type: "active",
      predicate: (query) => isUnavailable(query.state.error),
    }, { cancelRefetch: false });
  }
  return (
    <div role="status" className="fixed bottom-4 inset-x-4 z-50 mx-auto flex max-w-lg items-center gap-3 rounded-xl bg-slate-900 p-4 text-sm text-white shadow-lg">
      <span>No se pudieron actualizar algunos datos. La información visible puede estar desactualizada.</span>
      <button type="button" className="rounded-lg border px-3 py-2" onClick={retry}>Reintentar</button>
    </div>
  );
}
