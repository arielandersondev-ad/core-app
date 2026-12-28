import { useId, type SelectHTMLAttributes, type ReactNode } from "react";
import { Label } from "./Label";

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  selectSize?: "sm" | "md";
  error?: string;
  options?: SelectOption[];
  children?: ReactNode;
}

export function Select({
  label,
  children,
  options,
  selectSize = "md",
  error,
  className = "",
  id: providedId,
  disabled,
  "aria-describedby": describedBy,
  "aria-invalid": invalid,
  ...props
}: SelectProps) {
  const generatedId = useId();
  const id = providedId ?? generatedId;
  const messageId = error ? `${id}-message` : undefined;
  const description = [describedBy, messageId].filter(Boolean).join(" ") || undefined;
  const heightClass = selectSize === "sm" ? "h-9 text-xs" : "h-11 text-sm";

  return (
    <div className="flex min-w-0 flex-col gap-1 w-full">
      {label && <Label htmlFor={id}>{label}</Label>}
      <div className="relative w-full">
        <select
          id={id}
          aria-invalid={error ? true : invalid}
          aria-describedby={description}
          disabled={disabled}
          {...props}
          className={`${heightClass} w-full px-3 pr-8 ui-field border ${
            error ? "border-[var(--danger)] ring-1 ring-[var(--danger)]/30" : "border-[var(--border-strong)]"
          } text-[var(--foreground)] focus:outline-none focus:ring-2 focus:ring-[var(--ring)]/30 focus:border-[var(--primary)] disabled:opacity-50 disabled:cursor-not-allowed appearance-none cursor-pointer ${className}`}
        >
          {options
            ? options.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))
            : children}
        </select>
        <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-[var(--muted)]">
          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </div>
      </div>
      {error && <p id={messageId} className="text-xs text-[var(--danger)] font-medium">{error}</p>}
    </div>
  );
}
