import Link from "next/link";
import { PRODUCT_NAME } from "@/shared/brand/brand";

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-[var(--background)] text-[var(--foreground)] flex flex-col justify-between">
      {/* Header */}
      <header className="h-16 border-b border-[var(--border)] px-6 flex items-center justify-between bg-[var(--surface)]">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 bg-emerald-600 rounded-lg flex items-center justify-center text-white text-lg">
            🦷
          </div>
          <span className="font-display font-bold text-base">
            {PRODUCT_NAME}
          </span>
        </div>
        <Link
          href="/login"
          className="h-9 px-4 bg-[var(--primary)] text-[var(--primary-foreground)] rounded-xl text-xs font-semibold flex items-center"
        >
          Acceso Equipo
        </Link>
      </header>

      {/* Hero */}
      <main className="flex-1 flex flex-col items-center justify-center p-6 text-center max-w-2xl mx-auto">
        <span className="px-3 py-1 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-xs font-mono font-semibold mb-4">
          Gestión clínica odontológica
        </span>
        <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight mb-4">
          Tu consultorio dental, en un solo lugar
        </h1>
        <p className="text-sm sm:text-base text-[var(--muted)] mb-8 leading-relaxed">
          Agenda, pacientes, atenciones clínicas y cobros de tu clínica en un
          mismo sistema. Ingresa con tu cuenta para continuar.
        </p>

        <Link
          href="/login"
          className="w-full sm:w-auto h-12 px-6 bg-[var(--primary)] text-[var(--primary-foreground)] rounded-xl font-semibold flex items-center justify-center gap-2 shadow-sm"
        >
          <span>Ingresar</span>
          <span>→</span>
        </Link>
      </main>

      {/* Footer */}
      <footer className="py-6 border-t border-[var(--border)] text-center text-xs text-[var(--muted)]">
        {PRODUCT_NAME}
      </footer>
    </div>
  );
}
