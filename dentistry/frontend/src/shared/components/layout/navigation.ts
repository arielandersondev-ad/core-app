import type { ReactNode } from "react";
import { Icons } from "../icons/icons";
import { canViewTeam, isModuleEnabled, type DentistryModule, type SessionPlan } from "@/shared/plan/plan-access";
import { BRANCH_SWITCH_PERMISSION } from "@/infrastructure/auth/session";

export type AppSection =
  | "dashboard"
  | "pacientes"
  | "agenda"
  | "servicios"
  | "inventario"
  | "mi-clinica"
  | "mi-perfil";

export const NAV_ITEMS: readonly {
  section: AppSection;
  /** null: pantalla sin funcionalidad todavía; se muestra con cualquier plan. */
  module: DentistryModule | null;
  label: string;
  href: string;
  icon: ReactNode;
  /** Módulo en construcción: lleva la insignia "Pronto" y nunca es destino por defecto. */
  comingSoon?: boolean;
  /** Permiso de Core sin el cual el ítem no se muestra. */
  permission?: string;
}[] = [
  {
    section: "dashboard",
    module: "dashboard",
    label: "Dashboard",
    href: "/dashboard",
    icon: Icons.dashboard,
  },
  {
    section: "pacientes",
    module: "patients",
    label: "Pacientes",
    href: "/patients",
    icon: Icons.patients,
  },
  {
    section: "agenda",
    module: "agenda",
    label: "Agenda",
    href: "/agenda",
    icon: Icons.agenda,
  },
  // HAG-100: Servicios e Inventario aún no tienen funcionalidad; muestran una
  // pantalla en construcción. No dependen del plan porque no exponen nada.
  {
    section: "servicios",
    module: null,
    label: "Servicios",
    href: "/services",
    icon: Icons.services,
    comingSoon: true,
  },
  {
    section: "inventario",
    module: null,
    label: "Inventario",
    href: "/inventory",
    icon: Icons.inventory,
    comingSoon: true,
  },
  {
    section: "mi-clinica",
    module: null,
    label: "Mi clínica",
    href: "/my-clinic",
    icon: Icons.clinic,
    permission: BRANCH_SWITCH_PERMISSION,
  },
  // Los datos de la cuenta y el cambio de contraseña están disponibles con cualquier sesión.
  {
    section: "mi-perfil",
    module: null,
    label: "Mi perfil",
    href: "/my-profile",
    icon: Icons.profile,
  },
] as const;

/** El dashboard solo se marca en su propia ruta; el resto también en sus subrutas. */
export function isNavItemActive(pathname: string, href: string): boolean {
  return href === "/dashboard" ? pathname === "/dashboard" : pathname.startsWith(href);
}

/** Ítems de navegación incluidos en el plan de la organización y permitidos al usuario. */
export function navItemsForPlan(plan: SessionPlan | null, permissions: readonly string[] = []) {
  return NAV_ITEMS.filter(
    (item) =>
      (item.module === null || isModuleEnabled(plan, item.module)) &&
      (!item.permission || permissions.includes(item.permission) ||
        (item.section === "mi-clinica" && canViewTeam(plan, permissions))),
  );
}

export const SECTION_TITLES: Record<AppSection, string> = {
  dashboard: "Dashboard",
  pacientes: "Pacientes",
  agenda: "Agenda",
  servicios: "Servicios",
  inventario: "Inventario",
  "mi-clinica": "Mi clínica",
  "mi-perfil": "Mi perfil",
};
