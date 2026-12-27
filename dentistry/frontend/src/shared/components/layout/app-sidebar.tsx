"use client";

import { NavigationRail } from "@app/ui";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { isNavItemActive, navItemsForPlan } from "./navigation";
import { BrandMark } from "./brand-mark";
import { useAuthenticatedSession } from "@/infrastructure/auth/authenticated-session";
import { ThemeToggle } from "../theme-toggle/theme-toggle";
import { logoutAction } from "@/features/auth/actions/logout-action";
import { organizationDisplayName } from "@/shared/session/display-names";

const logoutIcon = (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
    <path d="m16 17 5-5-5-5" />
    <path d="M21 12H9" />
  </svg>
);

export function AppSidebar() {
  const pathname = usePathname();
  const session = useAuthenticatedSession();
  const { plan } = session;
  const organizationName = organizationDisplayName(session);

  return (
    <NavigationRail>
      <Link
        href="/dashboard"
        aria-label={`${organizationName}: ir al inicio`}
        title={organizationName}
        className="mx-auto flex max-w-full items-center gap-2 rounded-xl"
      >
        <BrandMark />
        <span className="rail-label truncate text-sm font-medium">{organizationName}</span>
      </Link>
      <nav aria-label="Navegación principal" className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto pt-3">
        {navItemsForPlan(plan, session.permissions).map(({ section, label, href, icon, comingSoon }) => {
          const title = comingSoon ? `${label} (pronto)` : label;
          return (
            <Link
              key={section}
              href={href}
              aria-current={isNavItemActive(pathname, href) ? "page" : undefined}
              title={title}
              aria-label={title}
              className="workspace-link shrink-0"
            >
              {icon}
              <span className="rail-label truncate">{label}</span>
              {comingSoon && <span className="rail-label ml-auto text-xs text-warning">Pronto</span>}
            </Link>
          );
        })}
      </nav>
      <div className="rail-label"><ThemeToggle variant="sidebar" /></div>
      <form action={logoutAction}>
        <button type="submit" aria-label="Cerrar sesión" title="Cerrar sesión" className="workspace-link">
          {logoutIcon}
          <span className="rail-label truncate">Cerrar sesión</span>
        </button>
      </form>
    </NavigationRail>
  );
}
