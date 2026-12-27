import { ReactNode } from "react";

export interface LabelProps {
  children: ReactNode;
  htmlFor?: string;
  className?: string;
}

export function Label({ children, htmlFor, className = "" }: LabelProps) {
  return (
    <label
      htmlFor={htmlFor}
      className={`block ui-caption mb-0.5 ${className}`}
    >
      {children}
    </label>
  );
}
