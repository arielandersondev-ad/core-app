"use client";

import { useServerInsertedHTML } from "next/navigation";
import { useRef } from "react";
import { THEME_INIT_SCRIPT } from "@app/ui/theme";

export function ThemeInit() {
  // El servidor puede emitir el documento por partes. El tema debe aplicarse
  // una sola vez, antes de pintar el contenido y sin recrear el script en React.
  const inserted = useRef(false);
  useServerInsertedHTML(() => {
    if (inserted.current) return null;
    inserted.current = true;
    return <script id="theme-init" dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />;
  });
  return null;
}
