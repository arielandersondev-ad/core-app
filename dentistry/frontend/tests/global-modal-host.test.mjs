import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createSourceLoader } from "./support/load-source.mjs";

const load = createSourceLoader();
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const {
  DEFAULT_APPOINTMENT_DURATION_MINUTES,
  addMinutesToWallTime,
  normalizePrefillDuration,
  normalizePrefillTime,
} = load("src/modules/clinic/utils/appointment-prefill.ts");
const { wallTimeToInstant } = load("src/shared/time/zoned-time.ts");
const { initialPatientValues, patientPrefillToFormValues } = load("src/features/patient/types/patient-form.ts");

const MODAL = "src/modules/clinic/components/CreateAppointmentModal.tsx";
const HOST = "src/features/global-modals/global-modal-host.tsx";

test("HAG-149 prefill de cita: hora y duración válidas o se ignoran", () => {
  assert.equal(DEFAULT_APPOINTMENT_DURATION_MINUTES, 30);
  assert.equal(normalizePrefillTime("15:30"), "15:30");
  assert.equal(normalizePrefillTime(" 08:05 "), "08:05");
  for (const invalid of [undefined, null, "", "9:00", "24:00", "15:60", "15h30"]) {
    assert.equal(normalizePrefillTime(invalid), undefined, String(invalid));
  }
  assert.equal(normalizePrefillDuration(45), 45);
  for (const invalid of [undefined, null, 0, -15, 12.5, Number.NaN, 24 * 60]) {
    assert.equal(normalizePrefillDuration(invalid), undefined, String(invalid));
  }
});

test("HAG-149 prefill de cita: el fin es inicio + duración en la zona de la sucursal", () => {
  assert.equal(addMinutesToWallTime("09:00", 30), "09:30");
  assert.equal(addMinutesToWallTime("09:45", 45), "10:30");
  assert.equal(addMinutesToWallTime("", 30), "");
  // Inicio y fin se convierten con la zona de la sucursal (La Paz, UTC-4).
  assert.equal(wallTimeToInstant("2026-12-10", "15:00", "America/La_Paz"), "2026-12-10T19:00:00.000Z");
  assert.equal(wallTimeToInstant("2026-12-10", addMinutesToWallTime("15:00", 60), "America/La_Paz"), "2026-12-10T20:00:00.000Z");
  // Pasar de medianoche produce una hora que se rechaza: la cita no cruza de día.
  assert.equal(wallTimeToInstant("2026-12-10", addMinutesToWallTime("23:30", 60), "America/La_Paz"), null);
});

test("HAG-149 CreateAppointmentModal: acepta initialTime, initialDurationMinutes e initialReason sin cambiar el alta normal", () => {
  const source = read(MODAL);
  assert.match(source, /initialTime\?: string;/);
  assert.match(source, /initialDurationMinutes\?: number;/);
  assert.match(source, /initialReason\?: string;/);
  // Reabrir con otros datos reinicia el formulario.
  assert.match(source, /const resetKey = open\s*\? `\$\{initialPatientId[^`]*prefillTime[^`]*prefillDuration[^`]*initialReason[^`]*`/);
  // Solo lo indicado reemplaza hora y motivo; sin datos se conserva el comportamiento previo.
  assert.match(source, /\.\.\.\(prefillTime \? \{ startTime: prefillTime \} : \{\}\)/);
  assert.match(source, /\.\.\.\(initialReason !== undefined \? \{ notes: initialReason \} : \{\}\)/);
  assert.match(source, /setDurationMinutes\(prefillDuration \?\? DEFAULT_APPOINTMENT_DURATION_MINUTES\)/);
  assert.match(source, /addMinutesToWallTime\(start, durationMinutes\)/);
  // Inicio y fin siguen pasando por la zona horaria de la sucursal.
  assert.match(source, /wallTimeToInstant\(form\.date, form\.startTime, timeZone\)/);
  assert.match(source, /wallTimeToInstant\(form\.date, endTime, timeZone\)/);
  // Los llamadores existentes no se tocan.
  assert.doesNotMatch(read("src/modules/clinic/views/Agenda.tsx"), /initialTime|initialReason|initialDurationMinutes/);
  assert.doesNotMatch(read("src/features/dashboard/components/dashboard-page.tsx"), /initialTime|initialReason|initialDurationMinutes/);
});

test("HAG-149 prefill de paciente: rellena solo los campos indicados", () => {
  assert.deepEqual({ ...patientPrefillToFormValues() }, { ...initialPatientValues });
  const values = patientPrefillToFormValues({
    firstName: " Ana ",
    lastName: "Rojas",
    documentNumber: "1234567",
    phone: "",
    email: null,
    birthDate: "1990-05-04",
  });
  assert.equal(values.firstName, "Ana");
  assert.equal(values.lastName, "Rojas");
  assert.equal(values.documentNumber, "1234567");
  assert.equal(values.birthDate, "1990-05-04");
  assert.equal(values.phone, "");
  assert.equal(values.email, "");
  assert.equal(values.sex, "");
  // No modifica los valores vacíos compartidos.
  assert.equal(initialPatientValues.firstName, "");
});

test("HAG-149 alta de paciente: initialValues llega al formulario y ?create=true sigue abriendo el alta", () => {
  assert.match(read("src/features/patient/components/forms/patient-form.tsx"), /patient \? patientToFormValues\(patient\) : patientPrefillToFormValues\(initialValues\)/);
  assert.match(read("src/features/patient/components/create-patient-dialog.tsx"), /initialValues=\{initialValues\}/);
  const button = read("src/features/patient/components/create-patient-button.tsx");
  assert.match(button, /searchParams\.get\("create"\) === "true"/);
  assert.match(button, /<CreatePatientDialog onClose=\{close\} onCreated=\{onCreated\} initialValues=\{initialValues\} \/>/);
});

test("HAG-149 host global: montado una vez en el layout de la plataforma", () => {
  const layout = read("src/app/(platform)/layout.tsx");
  assert.match(layout, /import \{ GlobalModalHost \} from "@\/features\/global-modals\/global-modal-host";/);
  // Dentro de QueryProvider (para invalidar consultas) y envolviendo el shell.
  // HAG-150: la paleta de comandos va entre el host y el shell para usar useGlobalModals().
  assert.match(layout, /<QueryProvider key=\{sessionScope\}>[\s\S]*<GlobalModalHost>\s*<CommandPaletteProvider><AppShell>\{children\}<\/AppShell><\/CommandPaletteProvider>\s*<\/GlobalModalHost>[\s\S]*<\/QueryProvider>/);
  assert.equal(layout.match(/<GlobalModalHost>/g).length, 1);
});

test("HAG-149 host global: API, sucursal activa, permisos e invalidación", () => {
  const source = read(HOST);
  assert.match(source, /^"use client";/);
  assert.match(source, /export function useGlobalModals\(\): GlobalModals/);
  assert.match(source, /openCreateAppointment: \(prefill\?: AppointmentPrefill\) => boolean;/);
  assert.match(source, /openCreatePatient: \(prefill\?: PatientPrefill\) => boolean;/);
  assert.match(source, /close: \(\) => void;/);
  // Sucursal activa de la sesión autenticada.
  assert.match(source, /const branchId = session\.context\.branchIds\[0\];/);
  assert.match(source, /branchId=\{branchId\}/);
  // Respeta plan y permisos como las acciones rápidas del inicio.
  assert.match(source, /isModuleEnabled\(session\.plan, "agenda"\) && session\.permissions\.includes\("dentistry:appointments:create"\)/);
  assert.match(source, /isModuleEnabled\(session\.plan, "patients"\) && session\.permissions\.includes\("dentistry:patients:create"\)/);
  // Prefill completo hacia el modal de cita y el alta de paciente.
  for (const prop of ["initialPatientId", "initialDate", "initialTime", "initialDurationMinutes", "initialReason", "practitionerMembershipId"]) {
    assert.match(source, new RegExp(`${prop}=\\{active\\.prefill\\.`), prop);
  }
  assert.match(source, /initialValues=\{active\.prefill\}/);
  // Solo se monta abierto: no duplica los modales de cada pantalla.
  assert.match(source, /active\?\.kind === "appointment" && \(/);
  assert.match(source, /active\?\.kind === "patient" &&/);
  // Al crear: aviso, invalidación y navegación al paciente nuevo.
  assert.match(source, /invalidateQueries\(\{ queryKey: patientQueryKeys\.all \}\)/);
  assert.match(source, /router\.push\(`\/patients\/\$\{encodeURIComponent\(patient\.id\)\}`\)/);
  assert.match(source, /const \{ pushToast \} = useToasts\(\)/);
  assert.match(read("src/app/(platform)/layout.tsx"), /<NotificationProvider>\s*[\s\S]*<GlobalModalHost>[\s\S]*<\/NotificationProvider>/);
  // La mutación de citas invalida toda la familia ["appointments"] (agenda, hoy, paciente).
  assert.match(read("src/modules/clinic/hooks/use-appointments.ts"), /useCreateAppointment[\s\S]*?invalidateQueries\(\{\s*queryKey: appointmentQueryKeys\.all/);
});
