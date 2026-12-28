import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createSourceLoader } from "./support/load-source.mjs";

const load = createSourceLoader();
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const exists = (path) => existsSync(new URL(`../${path}`, import.meta.url));
const plain = (value) => JSON.parse(JSON.stringify(value));

const { COMMAND_REGISTRY, handlerFor, paymentPrefillFromSlots } = load("src/features/command-palette/registry.ts");
const { COMMAND_ACTION_INTENTS } = load("src/features/command-palette/types/command.ts");
const { CATALOG } = load("src/features/command-palette/command-catalog.ts");
const { COMMAND_MESSAGES } = load("src/features/command-palette/utils/command-messages.ts");
const agendaUrl = load("src/modules/clinic/views/agenda/agenda-url.ts");
const prefs = load("src/modules/clinic/views/agenda/agenda-preferences.ts");
const payment = load("src/features/billing/utils/payment-prefill.ts");
const { minorToInputValue } = load("src/features/billing/utils/money.ts");

const PATIENT = { id: "p 1", label: "Ana Rojas", documentNumberMasked: "****738" };
const PATIENT_SLOTS = { patientName: "Ana Rojas", documentNumber: null };

function fakeContext(overrides = {}) {
  const calls = [];
  return {
    calls,
    context: {
      navigate: (href) => calls.push(["navigate", href]),
      allows: () => true,
      today: () => "2026-12-08",
      openCreatePatient: () => true,
      openCreateAppointment: () => true,
      findPractitioner: () => null,
      ...overrides,
    },
  };
}

test("HAG-153 registro: todos los intents del contrato tienen manejador", () => {
  for (const intent of COMMAND_ACTION_INTENTS) assert.ok(handlerFor(intent), intent);
  assert.deepEqual(Object.keys(COMMAND_REGISTRY).sort(), [...COMMAND_ACTION_INTENTS].sort());
  for (const intent of ["patient.open", "patient.encounters", "patient.health-profile", "encounter.create", "payment.register"]) {
    assert.equal(handlerFor(intent).patient, "required", intent);
  }
  assert.equal(handlerFor("agenda.show").patient, "none");
});

test("HAG-153 navegación del paciente: cada intent abre su ruta, que existe en la app", () => {
  const routes = {
    "patient.open": ["/patients/p%201", "src/app/(platform)/patients/[patientId]/page.tsx"],
    "patient.encounters": ["/patients/p%201/clinical-encounters", "src/app/(platform)/patients/[patientId]/clinical-encounters/page.tsx"],
    "patient.health-profile": ["/patients/p%201/health-profile", "src/app/(platform)/patients/[patientId]/health-profile/page.tsx"],
    "encounter.create": ["/patients/p%201/clinical-encounters/new", "src/app/(platform)/patients/[patientId]/clinical-encounters/new/page.tsx"],
  };
  for (const [intent, [href, file]] of Object.entries(routes)) {
    const { calls, context } = fakeContext();
    assert.deepEqual(plain(COMMAND_REGISTRY[intent].run(context, PATIENT_SLOTS, PATIENT)), { kind: "done" }, intent);
    assert.deepEqual(calls, [["navigate", href]], intent);
    assert.ok(exists(file), file);
    // Sin paciente no navega: navegación sin tarjeta de confirmación.
    const empty = fakeContext();
    assert.equal(COMMAND_REGISTRY[intent].run(empty.context, PATIENT_SLOTS, null).message, COMMAND_MESSAGES.patientRequired);
    assert.equal(empty.calls.length, 0);
  }
});

test("HAG-153 permisos: sin permiso no se navega y se avisa", () => {
  const denied = fakeContext({ allows: () => false });
  assert.equal(
    COMMAND_REGISTRY["encounter.create"].run(denied.context, PATIENT_SLOTS, PATIENT).message,
    COMMAND_MESSAGES.createEncounterForbidden,
  );
  assert.equal(
    COMMAND_REGISTRY["payment.register"].run(denied.context, { ...PATIENT_SLOTS, amountMinor: 5000, method: "CASH" }, PATIENT).message,
    COMMAND_MESSAGES.registerPaymentForbidden,
  );
  assert.equal(denied.calls.length, 0);
  assert.match(COMMAND_MESSAGES.registerPaymentForbidden, /^No tienes permiso/);
  // Las pantallas de consulta no piden permiso extra (la página ya lo controla).
  assert.equal(COMMAND_REGISTRY["patient.open"].run(denied.context, PATIENT_SLOTS, PATIENT).kind, "done");

  const plan = (modules) => (module) => modules.includes(module);
  const all = ["dentistry:payments:create", "dentistry:treatments:read"];
  assert.equal(payment.canRegisterPayments(plan(["payments", "treatments"]), all), true);
  assert.equal(payment.canRegisterPayments(plan(["treatments"]), all), false);
  assert.equal(payment.canRegisterPayments(plan(["payments", "treatments"]), ["dentistry:treatments:read"]), false);
});

test("HAG-153 agenda: fecha y profesional dictados en la URL; sin fecha, hoy", () => {
  const found = fakeContext({ findPractitioner: (name) => (name === "Márquez" ? { membershipId: "m-1", displayName: "Dra. Márquez" } : null) });
  COMMAND_REGISTRY["agenda.show"].run(found.context, { date: "2026-12-12", practitionerName: "Márquez" }, null);
  assert.deepEqual(found.calls, [["navigate", "/agenda?date=2026-12-12&practitioner=m-1"]]);

  const today = fakeContext();
  COMMAND_REGISTRY["agenda.show"].run(today.context, { date: null, practitionerName: "Nadie" }, null);
  assert.deepEqual(today.calls, [["navigate", "/agenda?date=2026-12-08"]]);

  const invalid = fakeContext();
  COMMAND_REGISTRY["agenda.show"].run(invalid.context, { date: "2026-02-30", practitionerName: null }, null);
  assert.deepEqual(invalid.calls, [["navigate", "/agenda?date=2026-12-08"]]);
});

test("HAG-153 agenda: lectura y validación de ?date= y ?practitioner=", () => {
  assert.deepEqual(plain(agendaUrl.parseAgendaSearchParams({ date: "2026-12-12", practitioner: "m-1" })), {
    date: "2026-12-12",
    practitionerMembershipId: "m-1",
  });
  assert.deepEqual(plain(agendaUrl.parseAgendaSearchParams({ date: ["2024-02-29", "x"] })), { date: "2024-02-29" });
  for (const date of ["2026-02-30", "2025-02-29", "2026-13-01", "12/12/2026", "", "2026-1-1"]) {
    assert.equal(agendaUrl.validAgendaDate(date), undefined, date);
  }
  assert.deepEqual(plain(agendaUrl.parseAgendaSearchParams({ practitioner: "../x" })), {});
  assert.deepEqual(plain(agendaUrl.parseAgendaSearchParams({ practitioner: "a b" })), {});
  assert.deepEqual(plain(agendaUrl.parseAgendaSearchParams({})), {});
  assert.equal(agendaUrl.agendaHref({}), "/agenda");
  assert.equal(agendaUrl.agendaHref({ date: "nope", practitionerMembershipId: "<x>" }), "/agenda");

  // El profesional de la URL manda solo si existe en la sucursal; si no, el recordado.
  assert.equal(prefs.resolvePractitionerChoice("m-2", "m-1", ["m-1", "m-2"]), "m-2");
  assert.equal(prefs.resolvePractitionerChoice("m-9", "m-1", ["m-1", "m-2"]), "m-1");
  assert.equal(prefs.resolvePractitionerChoice("m-9", null, ["m-1"]), null);
  assert.equal(prefs.resolvePractitionerChoice(null, "m-1", ["m-1"]), "m-1");
  assert.equal(prefs.resolvePractitionerChoice("m-2", "m-1", undefined), "m-2");

  const page = read("src/app/(platform)/agenda/page.tsx");
  assert.match(page, /parseAgendaSearchParams\(params\)/);
  assert.match(page, /initialDate=\{date\}/);
  assert.match(page, /initialPractitionerMembershipId=\{practitionerMembershipId\}/);
  const view = read("src/modules/clinic/views/Agenda.tsx");
  assert.match(view, /useAgendaAppointments\(\{ initialDate, initialPractitionerMembershipId \}\)/);
  const hook = read("src/modules/clinic/views/agenda/hooks/useAgendaAppointments.ts");
  assert.match(hook, /resolvePractitionerChoice\(requestedPractitioner, storedPractitioner/);
  // Elegir otro profesional en la barra deja de usar el de la URL.
  assert.match(hook, /setRequestedPractitioner\(null\);\s*storePractitioner\(id\);/);
});

test("HAG-153 abono: importe en centavos y medio dictados precargan la cuenta del paciente", () => {
  const { calls, context } = fakeContext();
  const slots = { ...PATIENT_SLOTS, amountMinor: 15050, method: "transfer" };
  assert.deepEqual(plain(COMMAND_REGISTRY["payment.register"].run(context, slots, PATIENT)), { kind: "done" });
  assert.deepEqual(calls, [["navigate", "/patients/p%201/account?collect=1&amountMinor=15050&method=TRANSFER"]]);

  assert.deepEqual(plain(paymentPrefillFromSlots(slots)), { amountMinor: 15050, method: "TRANSFER" });
  assert.equal(minorToInputValue(15050), "150.50");
  assert.equal(minorToInputValue(20000), "200");
  // Valores inválidos se descartan: el usuario los completa en el formulario.
  assert.deepEqual(plain(paymentPrefillFromSlots({ amountMinor: 12.5, method: "BITCOIN" })), {});
  assert.deepEqual(plain(paymentPrefillFromSlots({ amountMinor: 0, method: null })), {});
  assert.deepEqual(plain(paymentPrefillFromSlots({ amountMinor: -100 })), {});
  assert.deepEqual(plain(paymentPrefillFromSlots({ amountMinor: 2_147_483_648 })), {});
  assert.deepEqual(plain(paymentPrefillFromSlots({ amountMinor: null, method: "QR" })), { method: "QR" });
  assert.equal(payment.registerPaymentHref("p-1", {}), "/patients/p-1/account?collect=1");

  // La ruta de la cuenta valida lo que llega por URL.
  assert.equal(payment.parsePaymentPrefill({}), null);
  assert.equal(payment.parsePaymentPrefill({ amountMinor: "100" }), null);
  assert.deepEqual(plain(payment.parsePaymentPrefill({ collect: "1", amountMinor: "15050", method: "card" })), {
    amountMinor: 15050,
    method: "CARD",
  });
  assert.deepEqual(plain(payment.parsePaymentPrefill({ collect: "1", amountMinor: "1e3", method: "x" })), {});
});

test("HAG-153 abono: un tratamiento con saldo se abre; varios se eligen; ninguno se avisa", () => {
  const treatment = (id, overrides = {}) => ({
    id, title: id, status: "ACCEPTED", agreedPriceMinor: 10000, currency: "BOB", paidMinor: 0, balanceMinor: 10000, ...overrides,
  });
  assert.equal(payment.prefilledPaymentTarget([treatment("t1"), treatment("t2", { balanceMinor: 0 })], true).treatment.id, "t1");
  assert.equal(payment.prefilledPaymentTarget([treatment("t1"), treatment("t2")], true).kind, "choose");
  assert.equal(payment.prefilledPaymentTarget([treatment("t1", { status: "CANCELED" })], true).kind, "none");
  assert.equal(payment.prefilledPaymentTarget([treatment("t1")], false).kind, "forbidden");

  // El formulario de siempre recibe el importe y el medio; guardar sigue siendo su botón.
  const modal = read("src/features/billing/components/payment-modal.tsx");
  assert.match(modal, /method: initialMethod \?\? "CASH"/);
  const dialog = read("src/features/billing/components/treatment-payment-dialog.tsx");
  assert.match(dialog, /initialAmountMinor=\{prefill\?\.amountMinor\}/);
  assert.match(dialog, /initialMethod=\{prefill\?\.method\}/);
  const account = read("src/features/billing/components/patient-account-page.tsx");
  assert.match(account, /prefilledPaymentTarget\(treatments\.data\.items, canCollect\)/);
  assert.match(account, /prefill=\{collectPrefill\}/);
  assert.doesNotMatch(account, /register\.mutate|useRegisterTreatmentPayment/, "la cuenta no guarda por sí sola");
  const route = read("src/app/(platform)/patients/[patientId]/account/page.tsx");
  assert.match(route, /parsePaymentPrefill\(await searchParams\)/);
});

test("HAG-153 paleta: la agenda busca al profesional, hay ejemplo de navegación y no hay tarjeta para navegar", () => {
  const palette = read("src/features/command-palette/components/command-palette.tsx");
  assert.match(palette, /PRACTITIONER_INTENTS: readonly CommandActionIntent\[\] = \["appointment\.create", "agenda\.show"\]/);
  assert.match(palette, /canRegisterPayments\(/);
  assert.equal(CATALOG["patient.health-profile"].example, "Historia clínica de Ana");
  for (const intent of ["patient.open", "patient.encounters", "patient.health-profile", "encounter.create", "payment.register", "agenda.show"]) {
    const { context } = fakeContext();
    assert.notEqual(COMMAND_REGISTRY[intent].run(context, PATIENT_SLOTS, PATIENT).kind, "confirm", intent);
  }
});

test("IA-05 los tratamientos requieren un paciente resuelto y no producen escrituras", () => {
  const { context, calls } = fakeContext();
  const slots = { treatmentName: "Ortodoncia", amountMinor: 300000 };
  for (const intent of COMMAND_ACTION_INTENTS.filter(id => id.startsWith("treatment."))) {
    const handler = COMMAND_REGISTRY[intent];
    assert.equal(handler.patient, "required");
    assert.equal(handler.run(context, slots, null).message, COMMAND_MESSAGES.patientRequired);
    assert.deepEqual(handler.run(context, slots, PATIENT), {kind:"treatment", intent, slots, patient:PATIENT});
  }
  assert.deepEqual(calls, []);
});

test("IA-05 el odontograma solo recibe el paciente, la pieza válida y el modo de navegación", () => {
  for (const [intent, toothNumber, suffix] of [
    ["odontogram.open", null, ""],
    ["odontogram.tooth", "55", "?tooth=55"],
    ["odontogram.history", null, "?mode=history"],
    ["odontogram.finding", "24", "?tooth=24&mode=finding"],
  ]) {
    const { context, calls } = fakeContext();
    const cmd = COMMAND_REGISTRY[intent];
    assert.equal(cmd.run(context, {}, null).kind, "message");
    assert.equal(cmd.run(context, {toothNumber, diagnosis:"texto privado"}, PATIENT).kind, "done");
    assert.deepEqual(calls, [["navigate", "/patients/"+encodeURIComponent(PATIENT.id)+"/odontogram"+suffix]]);
  }
  for (const toothNumber of ["56", "12&mode=history", null]) {
    const { context, calls } = fakeContext();
    assert.equal(COMMAND_REGISTRY["odontogram.finding"].run(context, {toothNumber}, PATIENT).kind, "message");
    assert.deepEqual(calls, []);
  }
});
