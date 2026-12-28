"use client";

import { Children, useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "../ui/Symbols";

interface Props {
  children: ReactNode;
  className: string;
  activeIndex: number;
}

export function MobileNavigation({ children, className, activeIndex }: Props) {
  const viewport = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLUListElement>(null);
  const count = Children.count(children);
  const [edges, setEdges] = useState({ start: true, end: true });

  useEffect(() => {
    const container = viewport.current;
    const list = row.current;
    if (!container || !list) return;

    function updateEdges() {
      if (!list) return;
      const start = list.scrollLeft <= 1;
      const end = list.scrollWidth - list.clientWidth - list.scrollLeft <= 1;
      setEdges(prev => prev.start === start && prev.end === end ? prev : { start, end });
    }

    const observer = new ResizeObserver(() => {
      if (!container.clientWidth) return;
      // Medir el ancho exterior evita que las flechas alteren su propia condición de visibilidad.
      const minimumWidth = 4.125 * parseFloat(getComputedStyle(container).fontSize);
      const overflow = count * minimumWidth > container.clientWidth;
      container.dataset.overflow = String(overflow);
      const slots = overflow ? Math.max(1, Math.floor(list.clientWidth / minimumWidth)) : count;
      list.style.setProperty("--dock-slots", String(slots));
      const link = list.querySelector<HTMLElement>('a[aria-current="page"]');
      if (link) {
        const start = link.offsetLeft;
        const end = start + link.offsetWidth;
        if (start < list.scrollLeft || end > list.scrollLeft + list.clientWidth) {
          list.scrollTo({ left: (start + end - list.clientWidth) / 2, behavior: "instant" });
        }
      }
      updateEdges();
    });
    observer.observe(container);
    list.addEventListener("scroll", updateEdges, { passive: true });
    return () => {
      observer.disconnect();
      list.removeEventListener("scroll", updateEdges);
    };
  }, [activeIndex, count]);

  function move(direction: number) {
    const list = row.current;
    if (list) list.scrollBy({ left: direction * list.clientWidth });
  }

  if (!count) return null;
  return (
    <nav aria-label="Navegación móvil" data-bubble={activeIndex >= 0 ? "up" : "down"}
      className={`workspace-dock ${className}`}>
      <div ref={viewport} className="dock-viewport">
        <button type="button" aria-label="Mostrar destinos anteriores" disabled={edges.start} onClick={() => move(-1)}>
          <Icon name="back" />
        </button>
        <ul ref={row} className="relative flex h-14 min-w-0 flex-1 overflow-x-auto overscroll-x-contain motion-safe:scroll-smooth"
          onKeyDown={event => {
            if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
            const links = Array.from(event.currentTarget.querySelectorAll("a"));
            const index = links.findIndex(link => link === event.target);
            if (index < 0) return;
            const next = { Home: 0, End: links.length - 1, ArrowLeft: index - 1, ArrowRight: index + 1 }[event.key];
            if (next === undefined || !links[next]) return;
            event.preventDefault();
            links[next].focus();
          }}>
          {children}
        </ul>
        <button type="button" aria-label="Mostrar destinos siguientes" disabled={edges.end} onClick={() => move(1)}>
          <Icon name="forward" />
        </button>
      </div>
    </nav>
  );
}
