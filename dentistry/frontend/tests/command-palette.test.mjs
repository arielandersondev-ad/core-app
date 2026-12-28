import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { NextRequest } from "next/server.js";
import { createBffLoader, createSourceLoader } from "./support/load-source.mjs";

const load = createSourceLoader();
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const { COMMAND_REGISTRY, DEFAULT_DOCUMENT_TYPE, handlerFor, patientPrefillFromSlots } = load("src/features/command-palette/registry.ts");
const {
  buildAppointmentRequest,
  candidateDetail,
  civilDateLabel,
  decideCandidates,
  draftToPrefill,
  patientCriteria,
  planAppointment,
} = load("src/features/command-palette/utils/command-flow.ts");
const { matchPractitioner, normalizeForMatch, splitPatientName } = load("src/features/command-palette/utils/command-matching.ts");
const {
  COMMAND_MESSAGES,
  interpretErrorMessage,
  patientNotFoundMessage,
  resolveErrorMessage,
} = load("src/features/command-palette/utils/command-messages.ts");
const { ApiError } = load("src/infrastructure/http/api-error.ts");
const { isCommandPaletteShortcut } = load("src/features/command-palette/utils/command-shortcut.ts");

const PALETTE = "src/features/command-palette/components/command-palette.tsx";
const PROVIDER = "src/features/command-palette/components/command-palette-provider.tsx";
const plain = (value) => JSON.parse(JSON.stringify(value));

const PATIENT = { id: "p-1", label: "Juan Pérez", documentNumberMasked: "****738" };
const candidate = (id, overrides = {}) => ({
  id,
  firstName: "Juan",
  lastName: `Pérez ${id}`,
  documentNumberMasked: "****738",
  birthDate: "1990-05-04",
  phoneMasked: "****321",
  ...overrides,
});

function fakeContext(overrides = {}) {
  const calls = [];
  return {
    calls,
    context: {
      navigate: (href) => calls.push(["navigate", href]),
      openCreatePatient: (prefill) => (calls.push(["patient", prefill]), true),
      openCreateAppointment: (prefill) => (calls.push(["appointment", prefill]), true),
      findPractitioner: () => null,
      ...overrides,
    },
  };
}

test("HAG-150 registro: cada intent del backend tiene manejador y unknown no", () => {
  // HAG-153 añadió navegación, agenda y abono.
  assert.deepEqual(Object.keys(COMMAND_REGISTRY).sort(), [
    "agenda.availability",
    "agenda.next",
    "agenda.show",
    "agenda.summary",
    "appointment.cancel",
    "appointment.create",
    "appointment.find",
    "appointment.reschedule",
    "encounter.create",
    "odontogram.finding",
    "odontogram.history",
    "odontogram.open",
    "odontogram.tooth",
    "patient.account",
    "patient.create",
    "patient.encounters",
    "patient.health-profile",
    "patient.open",
    "payment.register",
    "quotation.convert",
    "quotation.find",
    "quotation.pdf",
    "quotation.prepare",
    "service.create",
    "service.edit",
    "service.find",
    "treatment.balance",
    "treatment.budget",
    "treatment.create",
    "treatment.list",
    "treatment.pending",
    "treatment.progress",
  ]);
  assert.equal(handlerFor("unknown"), null);
  assert.equal(handlerFor("toString"), null);
  assert.equal(handlerFor("patient.account").patient, "required");
  assert.equal(handlerFor("patient.create").patient, "none");
  assert.equal(handlerFor("appointment.create").patient, "optional");
});

test("HAG-150 registro: patient.account navega a la cuenta del paciente", () => {
  const { calls, context } = fakeContext();
  assert.deepEqual(plain(COMMAND_REGISTRY["patient.account"].run(context, {}, PATIENT)), { kind: "done" });
  assert.deepEqual(calls, [["navigate", "/patients/p-1/account"]]);
  assert.equal(COMMAND_REGISTRY["patient.account"].run(context, {}, null).message, COMMAND_MESSAGES.patientRequired);
  // La ruta existe en la app.
  assert.ok(read("src/app/(platform)/patients/[patientId]/account/page.tsx"));
});

test("HAG-150 registro: patient.create abre el alta con el CI y su tipo", () => {
  const { calls, context } = fakeContext();
  const slots = { firstName: "Ana", lastName: "Rojas", documentNumber: "9167738", phone: "76543210", email: null, birthDate: "1990-05-04" };
  assert.equal(COMMAND_REGISTRY["patient.create"].run(context, slots, null).kind, "done");
  assert.deepEqual(plain(calls[0][1]), {
    firstName: "Ana", lastName: "Rojas", documentNumber: "9167738", documentType: "CI", phone: "76543210", birthDate: "1990-05-04",
  });
  assert.equal(DEFAULT_DOCUMENT_TYPE, "CI");
  // Sin CI no se fija el tipo (el formulario exige ambos o ninguno).
  assert.equal(patientPrefillFromSlots({ firstName: "Ana" }).documentType, undefined);
  // Sin permiso: mensaje en la paleta.
  const denied = fakeContext({ openCreatePatient: () => false });
  assert.equal(COMMAND_REGISTRY["patient.create"].run(denied.context, slots, null).message, COMMAND_MESSAGES.createPatientForbidden);
});

test("HAG-150 registro: crear paciente desde «No encontré» divide el nombre dictado", () => {
  assert.deepEqual(plain(splitPatientName(" Juan  Carlos Pérez ")), { firstName: "Juan", lastName: "Carlos Pérez" });
  assert.deepEqual(plain(splitPatientName("Juan")), { firstName: "Juan" });
  assert.deepEqual(plain(splitPatientName(null)), {});
  assert.deepEqual(plain(patientPrefillFromSlots({ patientName: "Juan Pérez", documentNumber: "123456" })), {
    firstName: "Juan", lastName: "Pérez", documentNumber: "123456", documentType: "CI",
  });
});

test("HAG-150 profesionales: coincidencia única, sin tildes ni mayúsculas y con todas las palabras", () => {
  const list = [
    { membershipId: "m-1", displayName: "Dra. María José Márquez" },
    { membershipId: "m-2", displayName: "Dr. José Pérez" },
    { membershipId: "m-3", displayName: "Lucía Pérez Gómez" },
  ];
  assert.equal(normalizeForMatch("  Dra. MÁRQUEZ "), "dra marquez");
  assert.equal(matchPractitioner("la doctora marquez", list)?.membershipId, "m-1");
  assert.equal(matchPractitioner("JOSE PEREZ", list)?.membershipId, "m-2");
  assert.equal(matchPractitioner("lucia", list)?.membershipId, "m-3");
  // Ambiguo (dos Pérez, dos José) o sin coincidencia → sin asignar.
  assert.equal(matchPractitioner("Pérez", list), null);
  assert.equal(matchPractitioner("José", list), null);
  assert.equal(matchPractitioner("Ramírez", list), null);
  assert.equal(matchPractitioner("Dr.", list), null);
  assert.equal(matchPractitioner(null, list), null);
});

test("HAG-150 decisión de candidatos: 0, 1 o varios", () => {
  assert.deepEqual(plain(decideCandidates({ candidates: [], hasMore: false })), { kind: "not-found" });
  const one = decideCandidates({ candidates: [candidate("a")], hasMore: false });
  assert.deepEqual(plain(one), { kind: "resolved", patient: { id: "a", label: "Juan Pérez a", documentNumberMasked: "****738" } });
  const many = decideCandidates({ candidates: [candidate("a"), candidate("b")], hasMore: true });
  assert.equal(many.kind, "choose");
  assert.equal(many.candidates.length, 2);
  assert.equal(many.hasMore, true);
  assert.equal(candidateDetail(candidate("a")), "CI ****738 · nac. 4 may 1990");
  assert.equal(candidateDetail(candidate("a", { birthDate: null })), "CI ****738 · tel. ****321");
});

test("HAG-150 criterios de paciente: nombre y/o CI, o ninguno", () => {
  assert.equal(patientCriteria({ date: "2026-12-10" }), null);
  assert.deepEqual(plain(patientCriteria({ patientName: " Juan ", documentNumber: null })), { name: "Juan" });
  assert.deepEqual(plain(patientCriteria({ patientName: null, documentNumber: "9167738" })), { documentNumber: "9167738" });
});

test("HAG-150 cita: completa → tarjeta; falta fecha, hora o paciente → alta con lo que haya", () => {
  const slots = { patientName: "Juan", date: "2026-12-12", time: "10:00", durationMinutes: null, reason: "Control", practitionerName: null };
  const card = planAppointment(slots, PATIENT, null);
  assert.equal(card.kind, "confirm");
  assert.deepEqual(plain(card.draft), {
    patientId: "p-1", patientLabel: "Juan Pérez", documentNumberMasked: "****738",
    date: "2026-12-12", time: "10:00", endTime: "10:30", durationMinutes: 30, reason: "Control",
  });
  const withPractitioner = planAppointment({ ...slots, durationMinutes: 45, practitionerName: "Márquez" }, PATIENT, { membershipId: "m-1", displayName: "Dra. Márquez" });
  assert.equal(withPractitioner.draft.endTime, "10:45");
  assert.equal(withPractitioner.draft.practitionerMembershipId, "m-1");
  assert.equal(planAppointment({ ...slots, practitionerName: "Nadie" }, PATIENT, null).draft.unmatchedPractitionerName, "Nadie");

  for (const [missing, patient] of [[{ date: null }, PATIENT], [{ time: null }, PATIENT], [{}, null]]) {
    const plan = planAppointment({ ...slots, ...missing }, patient, null);
    assert.equal(plan.kind, "modal", JSON.stringify(missing));
  }
  assert.deepEqual(plain(planAppointment({ ...slots, time: null }, PATIENT, { membershipId: "m-1", displayName: "X" }).prefill), {
    patientId: "p-1", patientLabel: "Juan Pérez", date: "2026-12-12", reason: "Control", practitionerMembershipId: "m-1",
  });
  assert.deepEqual(plain(planAppointment({ ...slots, durationMinutes: 60 }, null, null).prefill), {
    date: "2026-12-12", time: "10:00", durationMinutes: 60, reason: "Control",
  });
  assert.deepEqual(plain(draftToPrefill(card.draft)), {
    patientId: "p-1", patientLabel: "Juan Pérez", date: "2026-12-12", time: "10:00", durationMinutes: 30, reason: "Control",
  });
});

test("HAG-150 cita: appointment.create abre el alta o devuelve la tarjeta y respeta permisos", () => {
  const { calls, context } = fakeContext();
  const outcome = COMMAND_REGISTRY["appointment.create"].run(context, { date: "2026-12-12", time: "10:00" }, PATIENT);
  assert.equal(outcome.kind, "confirm");
  assert.equal(calls.length, 0, "la tarjeta no abre nada ni guarda");
  assert.equal(COMMAND_REGISTRY["appointment.create"].run(context, { date: null, time: "10:00" }, PATIENT).kind, "done");
  assert.equal(calls[0][0], "appointment");
  const denied = fakeContext({ openCreateAppointment: () => false });
  assert.equal(COMMAND_REGISTRY["appointment.create"].run(denied.context, {}, null).message, COMMAND_MESSAGES.createAppointmentForbidden);
});

test("HAG-150 cita: mismo cuerpo que el modal, con la zona de la sucursal", () => {
  const draft = planAppointment({ date: "2026-12-10", time: "15:00", durationMinutes: 60, reason: " Control " }, PATIENT, { membershipId: "m-1", displayName: "X" }).draft;
  assert.deepEqual(plain(buildAppointmentRequest(draft, "b-1", "America/La_Paz")), {
    branchId: "b-1",
    patientId: "p-1",
    practitionerMembershipId: "m-1",
    scheduledStartAt: "2026-12-10T19:00:00.000Z",
    scheduledEndAt: "2026-12-10T20:00:00.000Z",
    reason: "Control",
  });
  // Cruzar medianoche o no tener sucursal: no se envía nada.
  const late = planAppointment({ date: "2026-12-10", time: "23:45", durationMinutes: 30 }, PATIENT, null).draft;
  assert.equal(buildAppointmentRequest(late, "b-1", "America/La_Paz"), null);
  assert.equal(buildAppointmentRequest(draft, "", "America/La_Paz"), null);
  assert.equal(civilDateLabel("2026-12-12"), "sábado, 12 de diciembre");
});

test("HAG-150 mensajes de error de interpretación y búsqueda", () => {
  assert.equal(interpretErrorMessage(new ApiError(403, "x", ["x"], "COMMANDS_NOT_ALLOWED")), "No tienes acciones disponibles por comando.");
  assert.equal(interpretErrorMessage(new ApiError(429, "x", ["x"], "COMMAND_RATE_LIMITED")), "Demasiadas órdenes seguidas, espera un momento.");
  assert.equal(interpretErrorMessage(new ApiError(503, "x")), "Los comandos no están disponibles ahora.");
  assert.equal(interpretErrorMessage(new ApiError(503, "x", ["x"], "COMMANDS_BUSY")), "El servicio de IA está saturado, inténtalo en unos segundos.");
  assert.equal(interpretErrorMessage(new ApiError(502, "x", ["x"], "COMMAND_INTERPRETATION_FAILED")), "No pude interpretar la orden. Inténtalo de nuevo.");
  assert.equal(interpretErrorMessage(new ApiError(0, "x")), "No pude interpretar la orden. Inténtalo de nuevo.");
  assert.equal(interpretErrorMessage(new Error("x")), "No pude interpretar la orden. Inténtalo de nuevo.");
  // HAG-155: sesión desactualizada tras quitar la función del plan.
  const notInPlan = new ApiError(403, "x", ["x"], "MODULE_NOT_IN_PLAN");
  assert.equal(interpretErrorMessage(notInPlan), "Este módulo no forma parte del plan de tu organización. Mejora tu plan para habilitarlo.");
  assert.equal(interpretErrorMessage(notInPlan, false), "Tu organización no tiene un plan vigente. Contacta al administrador.");
  assert.equal(resolveErrorMessage(new ApiError(403, "x")), "No tienes permiso para buscar pacientes.");
  assert.equal(resolveErrorMessage(new ApiError(500, "x")), COMMAND_MESSAGES.resolveFailed);
  assert.equal(patientNotFoundMessage("Juan", null), "No encontré a «Juan».");
  assert.equal(patientNotFoundMessage(undefined, "9167738"), "No encontré un paciente con CI 9167738.");
  assert.equal(COMMAND_MESSAGES.moreCandidates, "Hay más resultados, añade el apellido o el CI");
});

test("HAG-150 atajo Ctrl+K / Cmd+K en el layout de la plataforma", () => {
  assert.equal(isCommandPaletteShortcut({ key: "k", ctrlKey: true, metaKey: false, altKey: false, shiftKey: false }), true);
  assert.equal(isCommandPaletteShortcut({ key: "K", ctrlKey: false, metaKey: true, altKey: false, shiftKey: false }), true);
  assert.equal(isCommandPaletteShortcut({ key: "k", ctrlKey: false, metaKey: false, altKey: false, shiftKey: false }), false);
  assert.equal(isCommandPaletteShortcut({ key: "k", ctrlKey: true, metaKey: false, altKey: false, shiftKey: true }), false);
  const provider = read(PROVIDER);
  assert.match(provider, /window\.addEventListener\("keydown", handleKeyDown\)/);
  assert.match(provider, /event\.preventDefault\(\)/);
  const layout = read("src/app/(platform)/layout.tsx");
  assert.match(layout, /<GlobalModalHost>\s*<CommandPaletteProvider>[\s\S]*<\/CommandPaletteProvider>\s*<\/GlobalModalHost>/);
  // Acceso táctil visible en la barra superior.
  assert.match(read("src/shared/components/layout/app-navbar.tsx"), /<CommandPaletteTrigger \/>/);
});

test("HAG-155 la paleta solo existe si el plan incluye «Comandos de voz e IA»", () => {
  const provider = read(PROVIDER);
  assert.match(provider, /const enabled = isModuleEnabled\(plan, "commands"\)/);
  // Sin el módulo no se escucha Ctrl+K (no se llama a preventDefault) …
  assert.match(provider, /useEffect\(\(\) => \{\s*if \(!enabled\) return;\s*function handleKeyDown/);
  // … el contexto es null (el disparador de la barra superior no se muestra) …
  assert.match(provider, /enabled \? \{ open, close \} : null/);
  // … y la paleta no se monta.
  assert.match(provider, /\{enabled && isOpen && <CommandPalette onClose=\{close\} \/>\}/);
  assert.match(read("src/features/command-palette/components/command-palette-trigger.tsx"), /if \(!palette\) return null;/);
  // Un 403 MODULE_NOT_IN_PLAN con la sesión desactualizada usa el mensaje común.
  assert.match(read(PALETTE), /interpretErrorMessage\(error, session\.plan !== null\)/);
});

test("HAG-150 paleta: campo real, etiquetado y con foco; Esc cierra y no hay micrófono", () => {
  const source = read(PALETTE);
  assert.match(source, /<textarea[\s\S]*?aria-label="Escribe o dicta una orden"[\s\S]*?autoFocus[\s\S]*?\/>/);
  assert.match(source, /placeholder="¿En qué puedo ayudarte\?"/);
  assert.match(source, /caret-primary/);
  assert.match(source, /role="dialog"[\s\S]*aria-modal="true"/);
  assert.match(source, /event\.key === "Escape"[\s\S]*onClose\(\)/);
  assert.doesNotMatch(source, /SpeechRecognition|getUserMedia|microphone/i);
  // Varios candidatos: lista navegable con teclado sin volver a interpretar.
  assert.match(source, /role="listbox"/);
  assert.match(source, /aria-activedescendant=\{activeOption\}/);
  assert.match(source, /Continúa la MISMA orden/);
  // Guardar exige un clic en «Confirmar»; Enter en la tarjeta no guarda.
  assert.match(source, /else if \(step\.kind !== "confirm"\) void submit\(\)/);
  assert.match(source, /modals\.notifyAppointmentCreated\(appointment\)/);
});

test("HAG-150 alta de cita: muestra el nombre del paciente indicado aunque no esté en la primera página", () => {
  const modal = read("src/modules/clinic/components/CreateAppointmentModal.tsx");
  assert.match(modal, /initialPatient\?: \{ id: string; label: string \};/);
  assert.match(modal, /options=\{patientOptionsWithInitial\}/);
  const host = read("src/features/global-modals/global-modal-host.tsx");
  assert.match(host, /patientLabel\?: string;/);
  assert.match(host, /\{ id: active\.prefill\.patientId, label: active\.prefill\.patientLabel \}/);
  assert.match(host, /notifyAppointmentCreated: handleAppointmentCreated/);
});

const ORIGIN = "https://clinic.test";
const bffRequest = (path, method = "GET", body) =>
  new NextRequest(`${ORIGIN}/api/dentistry/${path}`, {
    method,
    ...(body ? { headers: { origin: ORIGIN, "content-type": "application/json" }, body: JSON.stringify(body) } : {}),
  });

test("HAG-150 BFF: resolve y interpret pasan por el proxy con sus restricciones", async (t) => {
  const { proxyToDentistry } = createBffLoader()("src/infrastructure/http/dentistry-proxy.ts");
  const calls = [];
  let respond = () => Response.json({ candidates: [], hasMore: false });
  t.mock.method(globalThis, "fetch", async (url, init) => (calls.push({ url, init }), respond()));

  const resolve = await proxyToDentistry(bffRequest("patients/resolve?name=Juan&documentNumber=9167738"), ["patients", "resolve"]);
  assert.equal(resolve.status, 200);
  assert.equal(calls.at(-1).url.href, "http://dentistry.test:3004/patients/resolve?name=Juan&documentNumber=9167738");
  assert.equal((await proxyToDentistry(bffRequest("patients/resolve?search=x"), ["patients", "resolve"])).status, 400);

  respond = () => Response.json({ intent: "unknown", slots: {}, summary: "x" });
  const interpret = await proxyToDentistry(bffRequest("commands/interpret", "POST", { text: "cita" }), ["commands", "interpret"]);
  assert.equal(interpret.status, 200);
  assert.deepEqual(JSON.parse(new TextDecoder().decode(calls.at(-1).init.body)), { text: "cita" });

  // 503 se conserva (comandos no disponibles) sin el cuerpo del backend; el resto de 5xx sigue siendo 502.
  respond = () => Response.json({ message: "private", code: "COMMANDS_UNAVAILABLE" }, { status: 503 });
  const unavailable = await proxyToDentistry(bffRequest("commands/interpret", "POST", { text: "cita" }), ["commands", "interpret"]);
  assert.equal(unavailable.status, 503);
  assert.doesNotMatch(await unavailable.text(), /private/);
  // HAG-158: del cuerpo solo pasa un `code` constante, para distinguir saturación de no disponible.
  respond = () => Response.json({ message: "private", code: "COMMANDS_BUSY" }, { status: 503 });
  const busy = await (await proxyToDentistry(bffRequest("commands/interpret", "POST", { text: "cita" }), ["commands", "interpret"])).json();
  assert.equal(busy.code, "COMMANDS_BUSY");
  assert.doesNotMatch(JSON.stringify(busy), /private/);
  respond = () => Response.json({ message: "private", code: "texto <script> privado" }, { status: 503 });
  const unsafe = await (await proxyToDentistry(bffRequest("commands/interpret", "POST", { text: "cita" }), ["commands", "interpret"])).json();
  assert.equal(unsafe.code, undefined);
  respond = () => Response.json({ message: "private" }, { status: 503 });
  assert.equal((await proxyToDentistry(bffRequest("patients"), ["patients"])).status, 502);
  respond = () => Response.json({ message: "x", code: "COMMAND_INTERPRETATION_FAILED" }, { status: 502 });
  assert.equal((await proxyToDentistry(bffRequest("commands/interpret", "POST", { text: "cita" }), ["commands", "interpret"])).status, 502);
  // Solo POST.
  assert.equal((await proxyToDentistry(bffRequest("commands/interpret"), ["commands", "interpret"])).status, 404);
});

const { freeIntervals, proposedSchedule, appointmentMatches } = load("src/features/command-palette/utils/agenda-actions.ts");
const zone = "America/La_Paz";
const slot = (start, end, status = "CONFIRMED") => ({
  scheduledStartAt: "2027-01-10T" + start + ":00-04:00",
  scheduledEndAt: "2027-01-10T" + end + ":00-04:00", status,
});

test("IA-06 calcula intervalos sin duplicar cruces y respeta el reloj y la duración", () => {
  const rows = [slot("10:00", "11:30"), slot("09:00", "10:15"), slot("12:00", "13:00", "CANCELED"), slot("07:00", "08:10")];
  const gaps = (now, minutes) => plain(freeIntervals(rows, "2027-01-10", zone, { startHour: 8, endHour: 13 }, now, minutes));
  assert.deepEqual(gaps(0), ["08:10 – 09:00", "11:30 – 13:00"]);
  assert.deepEqual(gaps(0, 60), ["11:30 – 13:00"]);
  assert.deepEqual(gaps(Date.parse("2027-01-10T16:00:01Z")), ["12:01 – 13:00"]);
});

test("IA-06 reprograma en hora local, mantiene duración y exige paciente y selección", () => {
  const row = slot("10:00", "11:30");
  assert.equal(proposedSchedule(row, "America/New_York", "2027-03-14", "02:30"), null);
  const next = proposedSchedule(row, zone, "2027-01-15", "23:00");
  assert.equal(Date.parse(next.scheduledStartAt), Date.parse("2027-01-16T03:00Z"));
  assert.equal(Date.parse(next.scheduledEndAt), Date.parse("2027-01-16T04:30Z"));
  assert.equal(appointmentMatches(row, "appointment.find", 0, zone, "10:00"), true);
  assert.equal(appointmentMatches(row, "agenda.next", Date.parse(row.scheduledEndAt), zone), false);
  for (const intent of ["appointment.cancel", "appointment.reschedule"]) {
    assert.equal(appointmentMatches({ ...row, status: "COMPLETED" }, intent, 0, zone), false);
    assert.equal(handlerFor(intent).run({}, {}, null).kind, "message");
    assert.equal(handlerFor(intent).run({}, {}, PATIENT).kind, "agenda");
  }
});
