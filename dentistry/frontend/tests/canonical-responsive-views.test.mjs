import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

test("HAG-28 Pacientes: Bimodal KPIs, tarjetas móviles con tel: clickeable, tabla desktop y scroll infinito", () => {
  const pagePath = path.resolve(
    __dirname,
    "../src/features/patient/views/patients-page.tsx",
  );
  const tablePath = path.resolve(
    __dirname,
    "../src/features/patient/components/patient-table.tsx",
  );
  const pageContent = fs.readFileSync(pagePath, "utf8");
  const tableContent = fs.readFileSync(tablePath, "utf8");

  // 1. KPIs bimodales
  assert.match(
    pageContent,
    /<CompactStatSummary[\s\S]*?items=\{compactMetrics\}/,
    "Pacientes debe renderizar CompactStatSummary en móvil",
  );
  assert.match(
    pageContent,
    /className="lg:hidden"/,
    "CompactStatSummary de Pacientes debe ocultarse en desktop grande",
  );
  assert.match(
    pageContent,
    /hidden\s+lg:grid\s+grid-cols-3/,
    "Pacientes debe mantener StatCards en desktop (>= 1024px)",
  );

  // 2. Tarjetas móviles y tabla desktop en patient-table.tsx
  assert.match(
    tableContent,
    /<div className="[^"]*\bmd:hidden\b[^"]*">\s*\{patients\.map\([\s\S]*?<article\s+key=\{patient\.id\}\s+className="[^"]*\bui-surface\b/,
    "Debe renderizar tarjetas móviles <article>",
  );
  assert.match(
    tableContent,
    /href=\{`tel:\$\{patient\.phone\}`\}/,
    "El teléfono del paciente debe ser un link clickeable tel:",
  );
  assert.match(
    tableContent,
    /hidden\s+md:block/,
    "Debe conservar la tabla tradicional completa en desktop",
  );
  assert.match(
    tableContent,
    /<table/,
    "Debe incluir etiqueta <table> en el contenedor de escritorio",
  );

  // 3. Scroll infinito
  assert.match(
    pageContent,
    /new\s+IntersectionObserver/,
    "Pacientes debe implementar IntersectionObserver para scroll infinito",
  );
  assert.match(
    pageContent,
    /ref=\{sentinelRef\}/,
    "Pacientes debe tener centinela para carga progresiva",
  );
  assert.match(
    pageContent,
    /animate-spin/,
    "Pacientes debe mostrar spinner discreto durante carga de siguiente lote",
  );
});
