import { ReactNode } from "react";

export interface SectionHeaderProps {
  children: ReactNode;
  className?: string;
}

export function SectionHeader({ children, className = "" }: SectionHeaderProps) {
  return (
    <p className={`px-4 pt-5 pb-2 ui-caption ${className}`}>
      {children}
    </p>
  );
}
