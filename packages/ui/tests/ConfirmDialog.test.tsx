import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ConfirmDialog } from "../src/components/ui/ConfirmDialog";
import { EmptyState } from "../src/components/ui/EmptyState";

const props = {
  title: "Suspender plan",
  description: "Se suspenderá el acceso.",
  confirmLabel: "Suspender",
  onCancel: vi.fn(),
  onConfirm: vi.fn(),
};

describe("Confirmaciones", () => {
  it("ofrece volver antes de confirmar y exige el motivo cuando corresponde", () => {
    const html = renderToStaticMarkup(<ConfirmDialog {...props} reasonLabel="Motivo" />);
    expect(html).toContain('aria-label="Suspender plan"');
    expect(html).toMatch(/<input[^>]+required/);
    expect(html).toMatch(/Volver.*<button[^>]+disabled/);
  });

  it("bloquea las dos acciones mientras guarda", () => {
    const html = renderToStaticMarkup(<ConfirmDialog {...props} busy />);
    expect(html.match(/<button[^>]+disabled/g)).toHaveLength(2);
    expect(html).not.toContain("Cerrar modal");
  });

  it("anuncia errores sin ocultar la acción", () => {
    const html = renderToStaticMarkup(<ConfirmDialog {...props} error="Sin conexión" />);
    expect(html).toContain('role="alert"');
    expect(html).toContain("Sin conexión");
    expect(html).toContain("Suspender");
  });
});

it("el estado vacío conserva el icono propio o usa una ilustración decorativa", () => {
  const html = renderToStaticMarkup(<EmptyState message="Sin registros" illustration="search" />);
  expect(html).toContain('<svg aria-hidden="true"');
  const custom = renderToStaticMarkup(<EmptyState message="Sin registros" icon={<span>Personalizado</span>} />);
  expect(custom).toContain("Personalizado");
  expect(custom).not.toContain("<svg");
});
