import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = path.join(root, "src");

function sourceFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.(ts|tsx)$/.test(entry.name) ? [full] : [];
  });
}

test("HAG-94: no quedan datos ficticios ni vistas que los consuman", () => {
  for (const removed of [
    "modules/clinic/__mocks__",
    "features/clinical-encounter-preview",
    "features/clinical-history",
    "app/(public)/clinical-history-demo",
    "app/(public)/clinical-encounter-demo-v2",
    "modules/clinic/views/CreateAppointment.tsx",
    "modules/clinic/views/AppointmentDetail.tsx",
    "modules/clinic/views/PatientDetail.tsx",
    "modules/clinic/views/Patients.tsx",
    "modules/clinic/views/CreatePatient.tsx",
    "modules/clinic/views/Payments.tsx",
    "modules/clinic/views/RegisterPayment.tsx",
    "modules/clinic/components/CreatePatientModal.tsx",
    "modules/clinic/components/RegisterPaymentModal.tsx",
  ]) {
    assert.equal(fs.existsSync(path.join(src, removed)), false, `${removed} debe estar retirado`);
  }

  for (const file of sourceFiles(src)) {
    const content = fs.readFileSync(file, "utf8");
    assert.doesNotMatch(content, /__mocks__|data\/mock["']/, `${path.relative(root, file)} no debe importar datos ficticios`);
  }
});

test("HAG-94: las personas y la sucursal de desarrollo solo viven en la herramienta de desarrollo", () => {
  const allowed = [path.join(src, "features", "dev-auth"), path.join(src, "app", "api", "dev")];
  for (const file of sourceFiles(src)) {
    if (allowed.some((dir) => file.startsWith(dir + path.sep))) continue;
    const content = fs.readFileSync(file, "utf8");
    assert.doesNotMatch(content, /DEV_PERSONAS|DEV_BRANCH_ID/, `${path.relative(root, file)} no debe usar identidades fijas de desarrollo`);
  }
});

test("HAG-94: la agenda abre el detalle real con ?citaId y deriva ?patientId a la ficha", () => {
  const page = fs.readFileSync(path.join(src, "app/(platform)/agenda/page.tsx"), "utf8");
  assert.match(page, /initialCitaId=\{citaId\}/);
  assert.match(page, /redirect\(`\/patients\/\$\{encodeURIComponent\(patientId\)\}`\)/);
  assert.doesNotMatch(page, /views\/(CreateAppointment|AppointmentDetail|PatientDetail)/);
});
