import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// HAG-137: sin marca ni datos de demostración visibles al usuario.
const read = (file) => readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
const visible = ["app/(public)/landing/page.tsx", "app/(public)/login/page.tsx", "app/layout.tsx", "modules/clinic/views/Agenda.tsx"];

test("ninguna pantalla visible conserva marca o datos de demostración", () => {
  for (const file of visible) {
    assert.doesNotMatch(read(file), /Dental Care|Santa Cruz|59171234567|wa\.me/, file);
  }
});

test("el landing no enlaza a rutas privadas y lleva al login", () => {
  const landing = read("app/(public)/landing/page.tsx");
  assert.doesNotMatch(landing, /href="\/agenda"/);
  assert.match(landing, /href="\/login"/);
});

test("la marca sale de una sola fuente y coincide con el producto", () => {
  const brand = read("shared/brand/brand.ts");
  assert.match(brand, /PRODUCT_NAME = "CrowAnt Dentistry"/);
  for (const file of ["app/(public)/landing/page.tsx", "app/(public)/login/page.tsx", "app/layout.tsx"]) {
    assert.match(read(file), /PRODUCT_NAME/, file);
  }
});

test("el WhatsApp de la agenda usa el nombre real de la organización de la sesión", () => {
  const agenda = read("modules/clinic/views/Agenda.tsx");
  assert.match(agenda, /context\.organizationName/);
  assert.equal((agenda.match(/clinicName/g) ?? []).length >= 3, true);
});
