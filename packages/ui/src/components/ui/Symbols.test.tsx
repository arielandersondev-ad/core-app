import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { Icon, IconButton, symbolNames } from "./Symbols";

it.each(symbolNames)("dibuja %s como SVG local y decorativo", (name) => {
  const html = renderToStaticMarkup(<Icon name={name} />);
  expect(html).toContain("<svg");
  expect(html).toContain('aria-hidden="true"');
  expect(html).not.toMatch(/<image|<img|<script/);
});
it("conserva el nombre accesible, el estado y el tipo de botón", () => {
  const html = renderToStaticMarkup(<IconButton name="edit" label="Editar limpieza" disabled />);
  expect(html).toContain('aria-label="Editar limpieza"');
  expect(html).toContain('type="button"');
  expect(html).toContain("disabled");
});
