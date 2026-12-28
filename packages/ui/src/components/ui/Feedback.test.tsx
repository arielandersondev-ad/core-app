import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { Input } from "./Input";
import { Select } from "./Select";
import { Skeleton } from "./Skeleton";
import { enqueue } from "./Notifications";

it.each(["table", "form", "patient", "agenda", "odontogram", "dashboard", "card"] as const)(
  "expone un único aviso al cargar %s",
  (layout) => {
    const html = renderToStaticMarkup(<Skeleton layout={layout} message="Cargando datos" />);
    expect(html.match(/role="status"/g)).toHaveLength(1);
    expect(html).toContain("Cargando datos");
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain(`data-layout="${layout}"`);
  },
);

it.each([Input, Select])("asocia errores sin perder la descripción del formulario", (Field) => {
  const html = renderToStaticMarkup(
    <Field id="campo" label="Nombre" error="Obligatorio" aria-describedby="ayuda" />,
  );
  expect(html).toContain('aria-describedby="ayuda campo-message"');
  expect(html).toContain('aria-invalid="true"');
  expect(html).toContain('id="campo-message"');
  expect(html).toContain('for="campo"');
});

it("asigna un identificador estable a los campos sin id", () => {
  const html = renderToStaticMarkup(<Input label="Nombre" hint="Nombre completo" />);
  const id = html.match(/for="([^"]+)"/)?.[1];
  expect(id).toBeTruthy();
  expect(html).toContain(`id="${id}"`);
  expect(html).toContain(`aria-describedby="${id}-message"`);
  expect(html).not.toContain("aria-invalid");
});

it("renueva avisos repetidos y conserva operaciones independientes", () => {
  const notice = { id: 1, message: "Guardado", tone: "success" } as const;
  const queue = enqueue([notice], { ...notice, id: 2 });
  expect(queue.map((item) => item.id)).toEqual([2]);
  expect(enqueue(queue, { ...notice, id: 3, tone: "warning" })).toHaveLength(2);
  const pending = { ...notice, tone: "pending" } as const;
  expect(enqueue([pending], { ...pending, id: 4 })).toHaveLength(2);
  expect(enqueue(queue, { ...notice, id: 5, action: { label: "Ver", run: () => undefined } })).toHaveLength(2);
});
