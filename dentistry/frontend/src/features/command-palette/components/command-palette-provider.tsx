"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CommandPalette } from "@/features/command-palette/components/command-palette";
import { isCommandPaletteShortcut } from "@/features/command-palette/utils/command-shortcut";
import { useAuthenticatedSession } from "@/infrastructure/auth/authenticated-session";
import { isModuleEnabled } from "@/shared/plan/plan-access";

type CommandPaletteControls = { open: () => void; close: () => void };

const CommandPaletteContext = createContext<CommandPaletteControls | null>(null);

/**
 * Controles de la paleta; null fuera de la plataforma o si el plan no incluye
 * «Comandos de voz e IA» (el disparador no se muestra).
 */
export function useCommandPalette(): CommandPaletteControls | null {
  return useContext(CommandPaletteContext);
}

/**
 * Paleta de comandos (HAG-150) en todo el layout de la plataforma. Va dentro de
 * GlobalModalHost para abrir las altas con datos. Ctrl+K / Cmd+K la abre o la
 * cierra desde cualquier pantalla; al cerrarse el foco vuelve a donde estaba.
 * HAG-155: es un extra de pago (módulo `commands`). Sin él no hay contexto, el
 * atajo no se escucha (Ctrl+K conserva su comportamiento del navegador) y la paleta
 * no se monta.
 */
export function CommandPaletteProvider({ children }: { children: ReactNode }) {
  const { plan } = useAuthenticatedSession();
  const enabled = isModuleEnabled(plan, "commands");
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
    if (!enabled) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (!isCommandPaletteShortcut(event)) return;
      event.preventDefault();
      // El editor conserva su propia confirmación de cambios pendientes.
      if (document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]:not([data-command-palette])')) return;
      if (isOpen) close();
      else open();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [enabled, isOpen, open, close]);

  const value = useMemo(() => (enabled ? { open, close } : null), [enabled, open, close]);

  return (
    <CommandPaletteContext.Provider value={value}>
      {children}
      {enabled && isOpen && <CommandPalette onClose={close} />}
    </CommandPaletteContext.Provider>
  );
}
