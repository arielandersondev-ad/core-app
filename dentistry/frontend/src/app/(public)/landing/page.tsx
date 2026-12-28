import { Icon } from "@app/ui/icons";
import { AnthillBackground } from "@app/ui/anthill";
import { BrandMark } from "@/shared/components/layout/brand-mark";
import Link from "next/link";
import { PRODUCT_NAME } from "@/shared/brand/brand";

export default function LandingPage() {
  return (
    <div className="workspace min-h-dvh overflow-y-auto text-[var(--foreground)] flex flex-col justify-between">
      <AnthillBackground />
      {/* Header */}
      <header className="ui-surface mx-3 mt-3 flex flex-wrap items-center justify-between gap-2 rounded-3xl p-3 sm:mx-6 sm:mt-6 sm:px-6">
        <div className="flex items-center gap-2.5">
          <BrandMark />
          <span className="font-display font-bold text-base">
            {PRODUCT_NAME}
          </span>
        </div>
        <Link
          href="/login"
          className="h-9 px-4 bg-[var(--primary)] text-[var(--primary-foreground)] ui-button ui-button--primary text-xs font-semibold flex items-center"
        >
          Acceso Equipo
        </Link>
      </header>

      {/* Hero */}
      <main className="flex-1 flex flex-col items-center justify-center p-6 text-center max-w-2xl mx-auto">
        <span className="px-3 py-1 rounded-full bg-primary-subtle text-primary text-sm font-medium mb-4">
          Gestión clínica odontológica
        </span>
        <h1 className="workspace-title text-balance mb-4">
          Tu consultorio dental, en un solo lugar
        </h1>
        <p className="text-sm sm:text-base text-[var(--muted)] mb-8 leading-relaxed">
          Agenda, pacientes, atenciones clínicas y cobros de tu clínica en un
          mismo sistema. Ingresa con tu cuenta para continuar.
        </p>

        <Link
          href="/login"
          className="w-full sm:w-auto h-12 px-6 bg-[var(--primary)] text-[var(--primary-foreground)] ui-button ui-button--primary font-semibold flex items-center justify-center gap-2 shadow-sm"
        >
          <span>Ingresar</span>
          <Icon name="forward" />
        </Link>
      </main>

      {/* Footer */}
      <footer className="py-6 border-t border-[var(--border)] text-center text-xs text-[var(--muted)]">
        {PRODUCT_NAME}
      </footer>
    </div>
  );
}
