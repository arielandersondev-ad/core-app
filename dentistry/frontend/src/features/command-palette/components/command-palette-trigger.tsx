"use client";

import { useCommandPalette } from "@/features/command-palette/components/command-palette-provider";
import { Icons } from "@/shared/components/ui";

/**
 * Acceso visible a la paleta de comandos para pantallas táctiles (en escritorio
 * también vale Ctrl+K / Cmd+K). Fuera de CommandPaletteProvider no se muestra.
 */
export function CommandPaletteTrigger() {
  const palette = useCommandPalette();
  if (!palette) return null;
  return (
    <button
      type="button"
      onClick={palette.open}
      aria-label="Abrir paleta de comandos (Ctrl+K)"
      aria-keyshortcuts="Control+K Meta+K"
      title="Escribe o dicta una orden (Ctrl+K)"
      className="flex h-10 shrink-0 items-center gap-2 rounded-lg px-2.5 text-muted transition-colors hover:bg-[color-mix(in_oklab,var(--foreground)_6%,transparent)] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
    >
      <span aria-hidden="true" className="grid place-items-center [&_svg]:size-[18px]">{Icons.search}</span>
      <kbd className="hidden rounded border border-border/70 px-1.5 py-0.5 font-sans text-[11px] font-medium leading-none lg:inline">
        Ctrl K
      </kbd>
    </button>
  );
}
