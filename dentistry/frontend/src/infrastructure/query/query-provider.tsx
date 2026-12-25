"use client";

import { type QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, useSyncExternalStore, type ReactNode } from "react";
import { isUnavailable } from "@/shared/plan/module-not-in-plan";
import { createQueryClient } from "@/infrastructure/query/query-client";

export function QueryProvider({ children }: { children: ReactNode }) {
  const [client] = useState(createQueryClient);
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
