"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { NavigationIcon } from "@/shared/components/icons/navigation-icon";
import type { NavigationItem } from "@/shared/navigation/navigation.types";
import { isNavigationItemActive } from "@/shared/navigation/navigation.utils";

type NavigationListProps = {
  items: readonly NavigationItem[];
  ariaLabel?: string;
  onNavigate?: () => void;
};

export function NavigationList({
  items,
  ariaLabel = "Navegación principal",
  onNavigate,
}: NavigationListProps) {
  const pathname = usePathname();

  return (
    <nav aria-label={ariaLabel}>
      <ul className="flex flex-col gap-1.5">
        {items.map((item) => {
          const isActive = isNavigationItemActive(pathname, item);

          return (
            <li key={item.id}>
              <Link
                href={item.href}
                onClick={onNavigate}
                aria-current={isActive ? "page" : undefined}
                className="workspace-link"
                title={item.label}
                aria-label={item.label}
              >
                <NavigationIcon name={item.icon} className="shrink-0" />
                <span className="rail-label truncate">{item.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}