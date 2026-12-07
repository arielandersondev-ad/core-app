"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CommandPalette } from "@/features/command-palette/components/command-palette";
import { isCommandPaletteShortcut } from "@/features/command-palette/utils/command-shortcut";

type CommandPaletteControls = { open: () => void; close: () => void };

const CommandPaletteContext = createContext<CommandPaletteControls | null>(null);

/** Controles de la paleta; null fuera de la plataforma (el disparador no se muestra). */
export function useCommandPalette(): CommandPaletteControls | null {
  return useContext(CommandPaletteContext);
}

/**
 * Paleta de comandos (HAG-150) en todo el layout de la plataforma. Va dentro de
 * GlobalModalHost para abrir las altas con datos. Ctrl+K / Cmd+K la abre o la
 * cierra desde cualquier pantalla; al cerrarse el foco vuelve a donde estaba.
 */
export function CommandPaletteProvider({ children }: { children: ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  const returnFocus = useRef<HTMLElement | null>(null);

  const open = useCallback(() => {
    if (document.activeElement instanceof HTMLElement) returnFocus.current = document.activeElement;
    setIsOpen(true);
  }, []);
  const close = useCallback(() => {
    setIsOpen(false);
    const target = returnFocus.current;
    returnFocus.current = null;
    // Si la acción abrió un modal, el foco ya está en él y no se le quita.
    requestAnimationFrame(() => {
      if (target?.isConnected && (document.activeElement === document.body || document.activeElement === null)) target.focus();
    });
  }, []);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (!isCommandPaletteShortcut(event)) return;
      event.preventDefault();
      if (isOpen) close();
      else open();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, open, close]);

  const value = useMemo(() => ({ open, close }), [open, close]);

  return (
    <CommandPaletteContext.Provider value={value}>
      {children}
      {isOpen && <CommandPalette onClose={close} />}
    </CommandPaletteContext.Provider>
  );
}
