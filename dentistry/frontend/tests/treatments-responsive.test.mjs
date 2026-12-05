import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ============================================================================
// HAG-84: Integración de TanStack Query en el DetailSheet con UX declarativa (Treatments.tsx se retiró en HAG-95)
// ============================================================================

test("HAG-84 AppointmentDetailSheet.tsx: Integra useAppointmentDetail con estado de error declarativo y reintento", () => {
  const sheetPath = path.resolve(
    __dirname,
    "../src/modules/clinic/components/AppointmentDetailSheet.tsx",
  );
  const content = fs.readFileSync(sheetPath, "utf8");

  assert.match(
    content,
    /useAppointmentDetail\(/,
    "AppointmentDetailSheet.tsx debe consumir useAppointmentDetail()",
  );
  assert.match(
    content,
    /refetchAppointment\(\)/,
    "Debe permitir reintentar la carga con refetchAppointment()",
  );
  assert.match(
    content,
    /role="alert"/,
    "Debe renderizar contenedor accesible con role alert para errores",
  );
  assert.match(
    content,
    /Reintentar/,
    "Debe incluir botón Reintentar en el estado de error",
  );
});
