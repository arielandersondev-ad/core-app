import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MobileNavigation } from "../src/components/layout/MobileNavigation";
import { NavigationRail } from "../src/components/layout/NavigationRail";

describe("Navegación de la plataforma", () => {
  it("omite la barra cuando no hay destinos disponibles", () => {
    expect(renderToStaticMarkup(
      <MobileNavigation activeIndex={-1} className="md:hidden">{[]}</MobileNavigation>
    )).toBe("");
  });

  it("mantiene los enlaces navegables en su orden y separa los controles de desplazamiento", () => {
    const html = renderToStaticMarkup(
      <MobileNavigation activeIndex={1} className="md:hidden">
        <li><a href="/agenda">Agenda</a></li>
        <li><a href="/services" aria-current="page">Servicios</a></li>
      </MobileNavigation>
    );
    expect(html).toContain('aria-label="Navegación móvil"');
    expect(html).toMatch(/Mostrar destinos anteriores.*<ul.*Agenda.*Servicios.*<\/ul>.*Mostrar destinos siguientes/);
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
  });

  it("inicia el menú contraído antes de leer la preferencia local", () => {
    const html = renderToStaticMarkup(<NavigationRail><nav>Secciones</nav></NavigationRail>);
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-label="Expandir menú"');
  });
});
