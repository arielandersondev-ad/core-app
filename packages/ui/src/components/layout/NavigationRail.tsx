"use client";

import { useState, type ReactNode } from "react";

export function NavigationRail({ children }: { children: ReactNode }) {
  const [expanded, setExpanded] = useState(false);
  const label = expanded ? "Contraer menú" : "Expandir menú";

  return (
    <aside className="workspace-rail" aria-label="Barra lateral" data-expanded={expanded}>
      <button
        className="workspace-link shrink-0"
        type="button"
        title={label}
        aria-label={label}
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
          <rect x="3" y="4" width="18" height="16" rx="4" />
          <path d="M9 4v16" />
          <path d={expanded ? "m16 9-3 3 3 3" : "m14 9 3 3-3 3"} />
        </svg>
        <span className="rail-label whitespace-nowrap">{label}</span>
      </button>
      {children}
    </aside>
  );
}
