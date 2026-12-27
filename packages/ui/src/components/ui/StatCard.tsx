import { ReactNode } from "react";

export type StatCardVariant = "default" | "success" | "warning" | "danger" | "accent";

export interface StatCardProps {
  label: string;
  value: string | number;
  sublabel?: string;
  variant?: StatCardVariant;
  icon?: ReactNode;
  onClick?: () => void;
  active?: boolean;
  className?: string;
}

const variantStyles: Record<
  StatCardVariant,
  { valueText: string; activeBorder: string; badgeBg: string }
> = {
  default: {
    valueText: "text-[var(--foreground)]",
    activeBorder: "border-[var(--primary)] bg-[var(--primary-subtle)]/40",
    badgeBg: "text-[var(--muted)]",
  },
  success: {
    valueText: "text-[var(--success)]",
    activeBorder: "border-[var(--success)] bg-[var(--success-subtle)]",
    badgeBg: "text-[var(--success)]",
  },
  warning: {
    valueText: "text-[var(--warning)]",
    activeBorder: "border-[var(--warning)] bg-[var(--warning-subtle)]",
    badgeBg: "text-[var(--warning)]",
  },
  danger: {
    valueText: "text-[var(--danger)]",
    activeBorder: "border-[var(--danger)] bg-[var(--danger-subtle)]",
    badgeBg: "text-[var(--danger)]",
  },
  accent: {
    valueText: "text-[var(--primary)] dark:text-[var(--primary-accent)]",
    activeBorder: "border-[var(--primary)] bg-[var(--primary-subtle)]",
    badgeBg: "text-[var(--primary)]",
  },
};

export function StatCard({
  label,
  value,
  sublabel,
  variant = "default",
  icon,
  onClick,
  active = false,
  className = "",
}: StatCardProps) {
  const styles = variantStyles[variant];
  const Component = onClick ? "button" : "div";

  return (
    <Component
      type={onClick ? "button" : undefined}
      onClick={onClick}
      className={`ui-surface p-5 gap-2 flex flex-col justify-between text-left transition-colors ${
        active
          ? `${styles.activeBorder} ring-1 ring-[var(--primary)]/30 shadow-xs`
          : onClick
            ? "hover:border-[var(--primary)] cursor-pointer"
            : ""
      } ${className}`}
    >
      <div className="flex items-center justify-between gap-2 w-full">
        <span className="text-sm font-medium">
          {label}
        </span>
        {icon && (
          <span className={`text-base sm:text-lg ${styles.badgeBg}`}>
            {icon}
          </span>
        )}
      </div>

      <div className="mt-2">
        <p
          className={`font-display font-normal text-3xl sm:text-4xl tracking-[-0.045em] tabular-nums leading-none ${styles.valueText}`}
        >
          {value}
        </p>
        {sublabel && (
          <p className="text-xs text-[var(--muted)] mt-1.5 line-clamp-1">
            {sublabel}
          </p>
        )}
      </div>
    </Component>
  );
}
