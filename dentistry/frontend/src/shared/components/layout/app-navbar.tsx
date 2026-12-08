"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { NAV_ITEMS, SECTION_TITLES, isNavItemActive } from "./navigation";
import { BrandMark } from "./brand-mark";
import { ThemeToggle } from "../theme-toggle/theme-toggle";
import { logoutAction } from "@/features/auth/actions/logout-action";
import { useAuthenticatedSession } from "@/infrastructure/auth/authenticated-session";
import { activeBranchLabel, organizationDisplayName } from "@/shared/session/display-names";
import { BRANCH_SWITCH_PERMISSION } from "@/infrastructure/auth/session";
import { CommandPaletteTrigger } from "@/features/command-palette/components/command-palette-trigger";

const PILL =
  "inline-flex max-w-[11rem] shrink-0 items-center gap-1.5 truncate rounded-full border border-border/70 bg-surface/70 px-2.5 py-1 text-xs font-medium text-muted";

function getSectionTitle(pathname: string): string {
  const item = [...NAV_ITEMS].reverse().find(({ href }) => isNavItemActive(pathname, href));
  return item ? SECTION_TITLES[item.section] : "Dashboard";
}

/** Barra superior translúcida que flota sobre `main`; degradado de abajo (más denso) hacia arriba. */
export function AppNavbar() {
  const pathname = usePathname();
  const title = getSectionTitle(pathname);
  const session = useAuthenticatedSession();
  const organizationName = organizationDisplayName(session);
  // HAG-103: la sucursal activa siempre a la vista; quien puede cambiarla llega desde aquí a
  // "Mi clínica" (también en móvil, donde la barra inferior no tiene ese ítem).
  const branchLabel = activeBranchLabel(session);
  const canSwitchBranch = session.permissions.includes(BRANCH_SWITCH_PERMISSION);

  return (
    <header className="absolute inset-x-0 top-0 z-30 flex h-[var(--shell-top)] items-center gap-2 bg-linear-to-t from-background/92 to-background/55 px-4 pt-[env(safe-area-inset-top)] backdrop-blur-xl backdrop-saturate-150 md:px-6 xl:px-8">
      {/* Mobile: logo */}
      <Link
        href="/dashboard"
        className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 md:hidden"
        title={organizationName}
      >
        <BrandMark className="size-8 rounded-[10px]" />
        <span className="min-w-0 truncate font-display text-[15px] font-semibold text-foreground">
          {organizationName}
        </span>
      </Link>

      {/* Tablet y escritorio: título; con el riel (768–1279 px) también la organización */}
      <div className="hidden min-w-0 flex-1 flex-col md:flex">
        <span className="truncate text-xs font-medium text-muted xl:hidden">{organizationName}</span>
        <h1 className="truncate font-display text-lg font-semibold leading-tight text-foreground">{title}</h1>
      </div>

      {branchLabel && (canSwitchBranch ? (
        <Link
          href="/my-clinic"
          title={`Sucursal activa: ${branchLabel}. Cambiar en Mi clínica`}
          aria-label={`Sucursal activa: ${branchLabel}. Cambiar de sucursal`}
          className={`${PILL} transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50`}
        >
          <span className="truncate">{branchLabel}</span>
        </Link>
      ) : (
        <span title={`Sucursal activa: ${branchLabel}`} className={PILL}>
          <span className="sr-only">Sucursal activa: </span>
          <span className="truncate">{branchLabel}</span>
        </span>
      ))}
      <CommandPaletteTrigger />
      <ThemeToggle variant="icon" />
      <Link
        href="/my-profile"
        className="flex h-10 items-center rounded-lg px-3 text-sm font-medium text-muted transition-colors hover:bg-[color-mix(in_oklab,var(--foreground)_6%,transparent)] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 md:hidden"
      >
        Perfil
      </Link>
      <form action={logoutAction} className="md:hidden">
        <button
          type="submit"
          className="h-10 rounded-lg px-3 text-sm font-medium text-muted transition-colors hover:bg-[color-mix(in_oklab,var(--foreground)_6%,transparent)] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          Salir
        </button>
      </form>
    </header>
  );
}
