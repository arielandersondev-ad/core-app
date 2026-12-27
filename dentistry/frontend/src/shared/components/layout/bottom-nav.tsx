"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { isNavItemActive, navItemsForPlan } from "./navigation";
import { useAuthenticatedSession } from "@/infrastructure/auth/authenticated-session";
import styles from "./bottom-nav.module.css";

export function BottomNav() {
  const pathname = usePathname();
  const { plan, permissions } = useAuthenticatedSession();
  const visibleItems = navItemsForPlan(plan, permissions);
  const activeIndex = visibleItems.findIndex(({ href }) => isNavItemActive(pathname, href));

  const scrollerRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef<HTMLAnchorElement>(null);

  // El usuario puede explorar libremente. Solo revelamos el destino al navegar o rotar.
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const showActive = () => {
      const current = activeRef.current;
      if (!current || !scroller.clientWidth) return;
      const start = current.offsetLeft;
      const end = start + current.offsetWidth;
      if (start < scroller.scrollLeft || end > scroller.scrollLeft + scroller.clientWidth) {
        scroller.scrollTo({ left: (start + end - scroller.clientWidth) / 2 });
      }
    };
    const updateEdges = () => {
      scroller.dataset.left = String(scroller.scrollLeft > 1);
      scroller.dataset.right = String(scroller.scrollWidth - scroller.clientWidth - scroller.scrollLeft > 1);
    };
    const observer = new ResizeObserver(() => {
      showActive();
      updateEdges();
    });
    observer.observe(scroller);
    scroller.addEventListener("scroll", updateEdges, { passive: true });
    return () => {
      observer.disconnect();
      scroller.removeEventListener("scroll", updateEdges);
    };
  }, [activeIndex, visibleItems.length]);

  return (
    <nav
      aria-label="Navegación móvil"
      data-bubble={activeIndex >= 0 ? "up" : "down"}
      className="workspace-dock fixed inset-x-0 bottom-0 z-40 md:hidden"
    >
      <div
        ref={scrollerRef}
        className={`${styles.scroller} relative overflow-x-auto overscroll-x-contain motion-safe:scroll-smooth`}
      >
        <ul className="flex h-14">
          {visibleItems.map(({ section, label, href, icon }, index) => (
            <li key={section} className="flex min-w-[4.25rem] flex-1">
              <Link
                ref={index === activeIndex ? activeRef : undefined}
                href={href}
                aria-current={index === activeIndex ? "page" : undefined}
                className="flex min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-full text-muted transition-colors hover:text-foreground motion-reduce:transition-none"
              >
                <span aria-hidden="true" className="[&_svg]:size-5">{icon}</span>
                <span className="max-w-full truncate px-1 text-[10px] font-medium">{label}</span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </nav>
  );
}
