import { Icon, type SymbolName } from "./Symbols";
import { type ReactNode, type HTMLAttributes } from "react";

export interface EmptyStateProps extends HTMLAttributes<HTMLDivElement> {
  message: string;
  description?: string;
  illustration?: SymbolName;
  icon?: ReactNode;
  action?: ReactNode;
  className?: string;
}

/**
 * EmptyState
 *
 * Componente expansivo de estado vacío para listas, tablas y paneles.
 * Ocupa siempre el máximo espacio disponible de su contenedor padre (`w-full h-full flex-1 min-h-0 justify-center`)
 * mediante Flexbox dinámico y control de overflow, cumpliendo la regla estricta de NO usar position: absolute.
 */
export function EmptyState({
  message,
  description,
  icon,
  illustration = "folder",
  action,
  className = "",
  ...rest
}: EmptyStateProps) {
  return (
    <div
      data-component="empty-state"
      className={`w-full h-full flex-1 min-h-0 flex flex-col items-center justify-center py-10 sm:py-16 px-4 gap-3 text-center ${className}`}
      {...rest}
    >
      {icon ? (
        <div className="size-14 rounded-full flex items-center justify-center text-[var(--primary)] bg-[var(--primary-subtle)] shrink-0">
          {icon}
        </div>
      ) : (
        <svg aria-hidden="true" width="140" height="84" viewBox="0 0 140 84" fill="none"
          className="shrink-0 text-[var(--primary)]">
          <path d="M12 58Q6 22 42 24T95 9Q136 8 125 46T72 74T12 58" fill="currentColor" opacity=".09" />
          <g stroke="currentColor" strokeLinecap="round" strokeWidth="1.6">
            <path d="M5 44C19 64 30 38 44 58S106 87 115 50Q118 36 135 36" strokeDasharray="2 5" opacity=".6" />
            <path d="M24 21v8m-4-4h8m82-13v10m-5-5h10" />
            <rect x="44" y="14" width="52" height="52" rx="17" fill="var(--surface-elevated)" />
          </g>
          <g transform="translate(54 24)"><Icon name={illustration} size={32} /></g>
          <g transform="translate(108 64) rotate(-40)" stroke="currentColor" strokeLinecap="round">
            <path d="M-3-5l3 5-3 5m7-10L2 0l2 5m2-6 3-3m-3 5 3 3" />
            <g fill="currentColor"><ellipse cx="-5" rx="3.5" ry="2.5" /><circle r="1.6" /><circle cx="4" r="2" /></g>
          </g>
        </svg>
      )}

      <div className="max-w-md">
        <p className="text-base tracking-tight font-medium text-[var(--foreground)] font-display">
          {message}
        </p>
        {description && (
          <p className="text-sm text-[var(--muted)] mt-1 leading-relaxed">
            {description}
          </p>
        )}
      </div>

      {action && <div className="mt-2 shrink-0">{action}</div>}
    </div>
  );
}
