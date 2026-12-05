import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

test("HAG-36 Pacientes (patients-page.tsx): Integra MobileFilterSheet y FilterTriggerButton", () => {
  const filePath = path.resolve(__dirname, "../src/features/patient/views/patients-page.tsx");
  const content = fs.readFileSync(filePath, "utf8");

  // 1. Imports
  assert.match(
    content,
    /MobileFilterSheet[\s\S]*?FilterTriggerButton/,
    "patients-page.tsx debe importar MobileFilterSheet y FilterTriggerButton",
  );

  // 2. Toolbar bimodal
  assert.match(
    content,
    /className="hidden md:flex items-center gap-3 w-full"/,
    "patients-page.tsx debe tener vista desktop en hidden md:flex",
  );
  assert.match(
    content,
    /className="md:hidden flex items-center gap-2 w-full"/,
    "patients-page.tsx debe tener vista móvil compacta en md:hidden",
  );

  // 3. FilterTriggerButton y Sheet
  assert.match(
    content,
    /<FilterTriggerButton[\s\S]*?activeCount=\{activeFilterCount\}/,
    "FilterTriggerButton en Pacientes debe estar conectado a activeFilterCount",
  );
  assert.match(
    content,
    /<MobileFilterSheet[\s\S]*?isOpen=\{isFilterSheetOpen\}[\s\S]*?title="Filtros de Pacientes"/,
    "MobileFilterSheet en Pacientes debe tener título 'Filtros de Pacientes'",
  );
});
