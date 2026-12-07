import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

test("HAG-32/HAG-94 Agenda.tsx: MobileFloatingActionMenu con Nueva Cita y Nuevo Paciente reales", () => {
  const agendaPath = path.resolve(
    __dirname,
    "../src/modules/clinic/views/Agenda.tsx",
  );
  const content = fs.readFileSync(agendaPath, "utf8");

  assert.match(
    content,
    /MobileFloatingActionMenu/,
    "Agenda.tsx debe importar y renderizar MobileFloatingActionMenu",
  );
  assert.match(
    content,
    /className="md:hidden"/,
    "Debe aplicar md:hidden para desaparecer en desktop",
  );
  assert.match(
    content,
    /label:\s*"Nueva Cita"[\s\S]*?setIsCreateApptOpen\(true\)/,
    "Debe incluir acción 'Nueva Cita' que abre CreateAppointmentModal",
  );
  assert.match(
    content,
    /label:\s*"Nuevo Paciente"[\s\S]*?setIsCreatePatientOpen\(true\)/,
    "Debe incluir acción 'Nuevo Paciente' que abre el alta real de paciente",
  );
  assert.match(
    content,
    /isCreatePatientOpen\s*&&\s*\(\s*<CreatePatientDialog/,
    "Agenda.tsx debe montar CreatePatientDialog (features/patient) controlado por isCreatePatientOpen",
  );
  // HAG-94: el cobro vive en la cuenta del paciente; no hay cobro global ni modales con datos ficticios.
  assert.doesNotMatch(content, /Cobro Rápido|RegisterPaymentModal|CreatePatientModal|__mocks__/);
  assert.doesNotMatch(
    content,
    /aria-label="Nueva cita rápida"/,
    "No debe quedar el botón flotante simple antiguo en Agenda.tsx",
  );
});

test("HAG-32 Pacientes (patients-page.tsx): Integra MobileFloatingActionMenu (md:hidden) con acción 'Nuevo Paciente'", () => {
  const patientsPagePath = path.resolve(
    __dirname,
    "../src/features/patient/views/patients-page.tsx",
  );
  const createBtnPath = path.resolve(
    __dirname,
    "../src/features/patient/components/create-patient-button.tsx",
  );

  const pageContent = fs.readFileSync(patientsPagePath, "utf8");
  const btnContent = fs.readFileSync(createBtnPath, "utf8");

  assert.match(
    pageContent,
    /<MobileFloatingActionMenu[\s\S]*?className="md:hidden"/,
    "patients-page.tsx debe incluir MobileFloatingActionMenu con md:hidden",
  );
  assert.match(
    pageContent,
    /label:\s*"Nuevo Paciente"[\s\S]*?setIsCreatePatientOpen\(true\)/,
    "patients-page.tsx debe tener la acción 'Nuevo Paciente' vinculada al modal de creación",
  );
  assert.match(
    btnContent,
    /className="hidden md:inline-flex"/,
    "El botón de cabecera de Nuevo paciente se preserva en desktop (hidden md:inline-flex)",
  );
});
