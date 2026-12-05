"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { switchBranchAction } from "@/features/my-clinic/actions/switch-branch-action";

/**
 * Tras un cambio correcto se refresca el árbol del servidor: el layout vuelve a leer
 * /auth/me y, como la sucursal forma parte de la clave del QueryProvider, toda la caché
 * de consultas de la sucursal anterior se descarta.
 */
export function useSwitchBranch() {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [pendingBranchId, setPendingBranchId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const switchTo = (branchId: string) => {
    setError(null);
    setPendingBranchId(branchId);
    startTransition(async () => {
      const result = await switchBranchAction(branchId);
      if (result.ok) router.refresh();
      else setError(result.message);
      setPendingBranchId(null);
    });
  };

  return { switchTo, isPending, pendingBranchId, error };
}
