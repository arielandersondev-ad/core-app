import type { ReactNode } from "react";
import { Icons } from "../icons/icons";
import { isModuleEnabled, type DentistryModule, type SessionPlan } from "@/shared/plan/plan-access";

export type AppSection =
  | "dashboard"
  | "pacientes"
  | "agenda"
  | "servicios"
  | "inventario";

export const NAV_ITEMS: readonly {
  section: AppSection;
  /** null: pantalla sin funcionalidad todavía; se muestra con cualquier plan. */
  module: DentistryModule | null;
  label: string;
  href: string;
  icon: ReactNode;
  showInBottomNav?: boolean;
  /** Módulo en construcción: lleva la insignia "Pronto" y nunca es destino por defecto. */
  comingSoon?: boolean;
}[] = [
  {
    section: "dashboard",
    module: "dashboard",
    label: "Dashboard",
    href: "/dashboard",
    icon: Icons.dashboard,
    showInBottomNav: true,
  },
  {
    section: "pacientes",
    module: "patients",
    label: "Pacientes",
    href: "/patients",
    icon: Icons.patients,
    showInBottomNav: true,
  },
  {
    section: "agenda",
    module: "agenda",
    label: "Agenda",
    href: "/agenda",
    icon: Icons.agenda,
    showInBottomNav: true,
  },
  // HAG-100: Servicios e Inventario aún no tienen funcionalidad; muestran una
  // pantalla en construcción. No dependen del plan porque no exponen nada.
  {
    section: "servicios",
    module: null,
    label: "Servicios",
    href: "/services",
    icon: Icons.services,
    showInBottomNav: false,
    comingSoon: true,
  },
  {
    section: "inventario",
    module: null,
    label: "Inventario",
    href: "/inventory",
    icon: Icons.inventory,
    showInBottomNav: false,
    comingSoon: true,
  },
] as const;

/** El dashboard solo se marca en su propia ruta; el resto también en sus subrutas. */
export function isNavItemActive(pathname: string, href: string): boolean {
  return href === "/dashboard" ? pathname === "/dashboard" : pathname.startsWith(href);
}

/** Ítems de navegación incluidos en el plan de la organización. */
export function navItemsForPlan(plan: SessionPlan | null) {
  return NAV_ITEMS.filter((item) => item.module === null || isModuleEnabled(plan, item.module));
}

export const SECTION_TITLES: Record<AppSection, string> = {
  dashboard: "Dashboard",
  pacientes: "Pacientes",
  agenda: "Agenda",
  servicios: "Servicios",
  inventario: "Inventario",
};
