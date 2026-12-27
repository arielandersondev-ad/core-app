"use client";

import { NavigationRail } from "@app/ui";
import Link from "next/link";
import { NavigationList } from "./navigation-list";
import { ThemeToggle } from "@/shared/components/theme-toggle/theme-toggle";
import { CrowAntBrand } from "@/shared/components/brand/CrowAntBrand";
import type { NavigationItem } from "@/shared/navigation/navigation.types";

type AppSidebarProps = {
  items: readonly NavigationItem[];
};

export function AppSidebar({ items }: AppSidebarProps) {
  return (
    <NavigationRail>
      <Link href="/dashboard" aria-label="Ir al resumen" className="mx-auto rounded-xl">
        <span className="rail-compact"><CrowAntBrand compact /></span>
        <span className="rail-label"><CrowAntBrand /></span>
      </Link>
      <div className="min-h-0 flex-1 overflow-y-auto pt-3">
        <NavigationList items={items} ariaLabel="Navegación de la plataforma" />
      </div>
      <div className="rail-compact mx-auto"><ThemeToggle variant="icon" /></div>
      <div className="rail-label"><ThemeToggle /></div>
    </NavigationRail>
  );
}
