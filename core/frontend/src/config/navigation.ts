import type { NavigationItem } from "@/shared/navigation/navigation.types";

export const navigationItems = [
  {
    id: "dashboard",
    label: "Resumen",
    mobileLabel: "Inicio",
    href: "/dashboard",
    aliases: ["/"],
    icon: "dashboard",
    match: "exact",
  },
  {
    id: "organizations",
    label: "Organizaciones",
    mobileLabel: "Clientes",
    href: "/organizations",
    icon: "organizations",
    match: "nested",
  },
  {
    id: "users",
    label: "Usuarios",
    mobileLabel: "Usuarios",
    href: "/users",
    icon: "users",
    match: "nested",
  },
  {
    id: "roles",
    label: "Roles y permisos",
    mobileLabel: "Roles",
    href: "/roles",
    icon: "roles",
    match: "nested",
  },
  {
    id: "plans",
    label: "Planes de suscripción",
    mobileLabel: "Planes",
    href: "/plans",
    icon: "plans",
    match: "nested",
  },
  {
    id: "settings",
    label: "Configuración",
    mobileLabel: "Config.",
    href: "/settings",
    icon: "settings",
    match: "nested",
  },
] as const satisfies readonly NavigationItem[];

export type NavigationItemId = (typeof navigationItems)[number]["id"];
