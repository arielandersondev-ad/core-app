import { useId, type InputHTMLAttributes, type ReactNode } from "react";
import { Label } from "./Label";

export type InputSize = "sm" | "md" | "lg";

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  hint?: string;
  error?: string;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
  inputSize?: InputSize;
}

const sizeClasses: Record<InputSize, string> = {
  sm: "h-9 text-xs px-3",
  md: "h-11 text-sm px-3",
  lg: "h-12 text-base px-4",
};

export function Input({
  label,
  hint,
  error,
  leftIcon,
  rightIcon,
  inputSize = "md",
  className = "",
  id: providedId,
  disabled,
  "aria-describedby": describedBy,
  "aria-invalid": invalid,
  ...props
}: InputProps) {
  const generatedId = useId();
  const id = providedId ?? generatedId;
  const messageId = error || hint ? `${id}-message` : undefined;
  const description = [describedBy, messageId].filter(Boolean).join(" ") || undefined;
  const isSm = inputSize === "sm";

  return (
    <div className="flex min-w-0 flex-col gap-1 w-full">
      {label && <Label htmlFor={id}>{label}</Label>}
      <div className="relative flex items-center w-full">
        {leftIcon && (
          <div
            className={`absolute left-3 text-[var(--muted)] pointer-events-none flex items-center justify-center shrink-0 ${
              isSm ? "scale-90" : ""
            }`}
          >
            {leftIcon}
          </div>
        )}
        <input
          id={id}
          aria-invalid={error ? true : invalid}
          aria-describedby={description}
          disabled={disabled}
          className={`${sizeClasses[inputSize]} w-full ${
            leftIcon ? "pl-9" : ""
          } ${rightIcon ? "pr-9" : ""} ui-field border ${
            error ? "border-[var(--danger)] ring-1 ring-[var(--danger)]/30" : "border-[var(--border-strong)]"
          } text-[var(--foreground)] placeholder:text-[var(--muted)] focus:outline-none focus:ring-2 focus:ring-[var(--ring)]/30 focus:border-[var(--primary)] disabled:opacity-50 disabled:cursor-not-allowed ${className}`}
          {...props}
        />
        {rightIcon && (
          <div
            className={`absolute right-3 text-[var(--muted)] flex items-center justify-center shrink-0 ${
              isSm ? "scale-90" : ""
            }`}
          >
            {rightIcon}
          </div>
        )}
      </div>
      {hint && !error && (
        <p id={messageId} className="text-xs text-[var(--muted)]">{hint}</p>
      )}
      {error && <p id={messageId} className="text-xs text-[var(--danger)] font-medium">{error}</p>}
    </div>
  );
}
