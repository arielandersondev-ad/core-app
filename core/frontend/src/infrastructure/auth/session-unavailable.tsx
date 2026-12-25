"use client";

import { useRouter } from "next/navigation";
import { useEffect, useTransition } from "react";

export function SessionUnavailable() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  useEffect(() => {
    const retry = () => startTransition(() => router.refresh());
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [router]);

  return (
    <section role="status" className="m-auto max-w-md p-6 text-center">
      <h1 className="text-xl font-semibold">Servicio temporalmente no disponible</h1>
      <p className="my-4">No pudimos verificar tu sesión. Comprueba tu conexión y vuelve a intentarlo.</p>
      <button type="button" className="rounded-xl border px-4 py-2" disabled={pending}
        onClick={() => startTransition(() => router.refresh())}>
        {pending ? "Conectando…" : "Reintentar"}
      </button>
    </section>
  );
}
