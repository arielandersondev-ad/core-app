"use client";

import { useAuthenticatedSession } from "@/infrastructure/auth/authenticated-session";
import {
  MODULE_NOT_IN_PLAN_TITLE,
  moduleNotInPlanMessage,
} from "@/shared/plan/module-not-in-plan";

/** Aviso en línea cuando el backend responde MODULE_NOT_IN_PLAN. Sin "Reintentar": no cambiaría. */
export function ModuleNotInPlanNotice({ compact = false }: { compact?: boolean }) {
  const { plan } = useAuthenticatedSession();
  const message = moduleNotInPlanMessage(plan !== null);

  if (compact) {
    return <p role="status" className="mt-1 text-xs text-[var(--muted)]">{message}</p>;
  }

  return (
    <div role="status" className="flex flex-col items-center gap-1 px-4 py-10 text-center text-sm">
      <p className="font-semibold text-[var(--foreground)]">{MODULE_NOT_IN_PLAN_TITLE}</p>
      <p className="text-[var(--muted)]">{message}</p>
    </div>
  );
}
