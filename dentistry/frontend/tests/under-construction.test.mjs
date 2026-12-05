import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const COMPONENT = "src/shared/components/under-construction/UnderConstruction.tsx";
const STYLES = "src/shared/components/under-construction/under-construction.module.css";

test("HAG-100: Servicios e Inventario muestran la pantalla en construcción sin llamar a la API", () => {
  for (const [route, label] of [
    ["src/app/(platform)/services/page.tsx", "Servicios"],
    ["src/app/(platform)/inventory/page.tsx", "Inventario"],
  ]) {
    const page = read(route);
    assert.match(page, /<UnderConstruction/);
    assert.match(page, new RegExp(`module="${label}"`));
    assert.doesNotMatch(page, /fetch\(|useQuery|requestJson|\/api\//, `${route} no debe consultar la API`);
  }
  assert.doesNotMatch(read(COMPONENT), /fetch\(|useQuery|requestJson|\/api\//);
});

test("HAG-100: la ilustración es accesible y usa el título del módulo", () => {
  const component = read(COMPONENT);
  assert.match(component, /role="img"/);
  assert.match(component, /aria-label=\{label\}/);
  assert.match(component, /hormiga trae bloques/);
  assert.match(component, /cuervo/);
  assert.match(component, /title=\{`\$\{module\} — en construcción`\}/);
});

test("HAG-100: la animación respeta prefers-reduced-motion y los tokens del tema", () => {
  const css = read(STYLES);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  const reduced = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce)"));
  for (const cls of ["antWalk", "crowFlight", "wing", "legsA", "legsB"]) {
    assert.match(reduced, new RegExp(`\\.${cls}`), `${cls} debe detenerse sin movimiento`);
  }
  assert.match(reduced, /animation: none/);
  // Sin colores fijos: todo sale de las variables del tema.
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b/);
});

test("HAG-100: las rutas en construcción pasan por la renovación de sesión", () => {
  const proxy = read("src/proxy.ts");
  assert.match(proxy, /"\/services\/:path\*"/);
  assert.match(proxy, /"\/inventory\/:path\*"/);
});
