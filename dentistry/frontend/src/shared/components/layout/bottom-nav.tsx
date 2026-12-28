"use client";

import { MobileNavigation } from "@app/ui/navigation";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { isNavItemActive, navItemsForPlan } from "./navigation";
import { useAuthenticatedSession } from "@/infrastructure/auth/authenticated-session";

export function BottomNav() {
  const pathname = usePathname();
  const { plan, permissions } = useAuthenticatedSession();
  const visibleItems = navItemsForPlan(plan, permissions);
  const activeIndex = visibleItems.findIndex(({ href }) => isNavItemActive(pathname, href));

  return (
    <MobileNavigation activeIndex={activeIndex} className="fixed inset-x-0 bottom-0 z-40 md:hidden">
      {visibleItems.map(({ section, label, href, icon, comingSoon }, index) => (
        <li key={section}>
          <Link
            href={href}
            aria-label={comingSoon ? label + " (pronto)" : label}
            aria-current={index === activeIndex ? "page" : undefined}
            className="flex min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-full text-muted transition-colors hover:text-foreground motion-reduce:transition-none"
          >
            <span aria-hidden="true" className="[&_svg]:size-5">{icon}</span>
            <span className="max-w-full truncate px-1 text-[10px] font-medium">{label}</span>
          </Link>
        </li>
      ))}
    </MobileNavigation>
  );
}
