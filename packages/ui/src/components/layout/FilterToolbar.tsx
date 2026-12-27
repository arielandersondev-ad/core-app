import { ReactNode } from "react";

export interface FilterToolbarProps {
  children: ReactNode;
  className?: string;
}

export function FilterToolbar({
  children,
  className = "",
}: FilterToolbarProps) {
  return (
    <div
      className={`flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 ui-surface p-3 sm:flex-wrap ${className}`}
    >
      {children}
    </div>
  );
}
