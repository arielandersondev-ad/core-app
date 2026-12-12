import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { createSourceLoader } from "./support/load-source.mjs";

// HAG-138: filtro por profesional, rango horario ajustable y carriles de la grilla.
const load = createSourceLoader();
const layout = load("src/modules/clinic/views/agenda/agenda-layout.ts");
const read = (file) => fs.readFileSync(file, "utf8");
const apt = (id, startTime, endTime) => ({ id, startTime, endTime });

test("rango horario: por defecto 08-20, ajustado por el usuario y ampliado por citas fuera", () => {
  const { DEFAULT_HOUR_RANGE, resolveHourRange, hourLabels, normalizeHourRange } = layout;
  assert.deepEqual({ ...DEFAULT_HOUR_RANGE }, { startHour: 8, endHour: 20 });
  assert.deepEqual({ ...resolveHourRange(DEFAULT_HOUR_RANGE, []) }, { startHour: 8, endHour: 20 });
  assert.equal(hourLabels(DEFAULT_HOUR_RANGE).length, 12);
  assert.equal(hourLabels(DEFAULT_HOUR_RANGE)[0], "08:00");
  assert.equal(hourLabels(DEFAULT_HOUR_RANGE).at(-1), "19:00");
  // Ajustado por el usuario, sin citas fuera.
  assert.deepEqual({ ...resolveHourRange({ startHour: 9, endHour: 18 }, [apt("a", "10:00", "11:00")]) }, { startHour: 9, endHour: 18 });
  // Una cita temprana y una tardía amplían ambos extremos.
  assert.deepEqual({ ...resolveHourRange(DEFAULT_HOUR_RANGE, [apt("a", "06:30", "07:30"), apt("b", "20:15", "21:15")]) }, { startHour: 6, endHour: 22 });
  // Una cita que termina justo a la hora de fin no amplía.
  assert.deepEqual({ ...resolveHourRange(DEFAULT_HOUR_RANGE, [apt("a", "19:00", "20:00")]) }, { startHour: 8, endHour: 20 });
  // Cruza la medianoche: llega al final del día.
  assert.equal(resolveHourRange(DEFAULT_HOUR_RANGE, [apt("a", "23:00", "00:30")]).endHour, 24);
  // Rangos inválidos vuelven al predeterminado.
  for (const bad of [null, {}, { startHour: 10, endHour: 10 }, { startHour: -1, endHour: 5 }, { startHour: 3, endHour: 25 }, { startHour: 1.5, endHour: 4 }]) {
    assert.deepEqual({ ...normalizeHourRange(bad) }, { startHour: 8, endHour: 20 });
  }
});

test("la posición de una cita parte del inicio del rango efectivo", () => {
  const { offsetPx, HOUR_ROW_PX } = layout;
  assert.equal(offsetPx(8 * 60, { startHour: 8, endHour: 20 }), 0);
  assert.equal(offsetPx(9 * 60 + 30, { startHour: 8, endHour: 20 }), 1.5 * HOUR_ROW_PX);
  assert.equal(offsetPx(7 * 60, { startHour: 6, endHour: 20 }), HOUR_ROW_PX);
});

test("las citas que se solapan se reparten en carriles y las demás ocupan todo el ancho", () => {
  const lanes = layout.assignLanes([
    apt("solo", "08:00", "09:00"),
    apt("a", "10:00", "11:00"),
    apt("b", "10:30", "11:30"),
    apt("c", "11:00", "12:00"), // empieza cuando termina a: reutiliza su carril
    apt("d", "13:00", "13:10"), // dura menos del mínimo y no se solapa
  ]);
  assert.deepEqual({ ...lanes.get("solo") }, { lane: 0, lanes: 1 });
  assert.deepEqual({ ...lanes.get("a") }, { lane: 0, lanes: 2 });
  assert.deepEqual({ ...lanes.get("b") }, { lane: 1, lanes: 2 });
  assert.deepEqual({ ...lanes.get("c") }, { lane: 0, lanes: 2 });
  assert.deepEqual({ ...lanes.get("d") }, { lane: 0, lanes: 1 });
  // Tres simultáneas: tres carriles; una cita corta se solapa con la mínima de 30 minutos.
  const triple = layout.assignLanes([apt("x", "09:00", "10:00"), apt("y", "09:00", "10:00"), apt("z", "09:10", "09:20")]);
  assert.deepEqual([...triple.values()].map((v) => v.lanes), [3, 3, 3]);
  assert.equal(new Set([...triple.values()].map((v) => v.lane)).size, 3);
});

test("preferencias: claves por usuario, valores inválidos y profesional que ya no existe", () => {
  const prefs = load("src/modules/clinic/views/agenda/agenda-preferences.ts");
  assert.notEqual(prefs.hourRangeStorageKey("u1"), prefs.hourRangeStorageKey("u2"));
  assert.match(prefs.hourRangeStorageKey("u1"), /u1$/);
  assert.match(prefs.practitionerStorageKey("u1"), /u1$/);
  assert.notEqual(prefs.hourRangeStorageKey("u1"), prefs.practitionerStorageKey("u1"));
  assert.deepEqual({ ...prefs.parseHourRange(JSON.stringify({ startHour: 7, endHour: 21 })) }, { startHour: 7, endHour: 21 });
  assert.deepEqual({ ...prefs.parseHourRange("{no es json") }, { startHour: 8, endHour: 20 });
  assert.deepEqual({ ...prefs.parseHourRange(null) }, { startHour: 8, endHour: 20 });
  assert.equal(prefs.validPractitionerChoice("m1", ["m1", "m2"]), "m1");
  assert.equal(prefs.validPractitionerChoice("m9", ["m1", "m2"]), null);
  assert.equal(prefs.validPractitionerChoice(null, ["m1"]), null);
});

test("la consulta de citas envía practitionerMembershipId solo cuando hay filtro", async () => {
  const urls = [];
  const { fetchAppointments } = createSourceLoader({
    "@/infrastructure/http/api": { api: { get: async (url) => { urls.push(url); return { data: [] }; } } },
  })("src/modules/clinic/api/appointments.ts");
  await fetchAppointments({ date: "2026-11-24", practitionerMembershipId: "m1" });
  await fetchAppointments({ date: "2026-11-24", practitionerMembershipId: undefined });
  assert.match(urls[0], /practitionerMembershipId=m1/);
  assert.doesNotMatch(urls[1], /practitionerMembershipId/);
});

test("la agenda pasa el profesional a la consulta del día y de la semana, y el BFF lo permite", () => {
  const hook = read("src/modules/clinic/views/agenda/hooks/useAgendaAppointments.ts");
  assert.match(hook, /useAppointments\(\{ date, practitionerMembershipId \}\)/);
  assert.match(hook, /endDate: addDaysIso\(weekStart, 6\), practitionerMembershipId/);
  assert.match(hook, /usePractitioners\(branchId\)/);
  assert.match(hook, /practitionerStorageKey\(userId\)/);
  assert.match(hook, /hourRangeStorageKey\(userId\)/);
  const proxy = read("src/infrastructure/http/dentistry-proxy.ts");
  const rule = proxy.match(/pattern: \/\^appointments\$\/,\s*query: \{\s*parameters: \[([^\]]*)\]/);
  assert.ok(rule && rule[1].includes('"practitionerMembershipId"'));
});

test("la grilla usa una sola fuente del rango y reparte en carriles", () => {
  const timeline = read("src/modules/clinic/views/agenda/AgendaTimeline.tsx");
  const hook = read("src/modules/clinic/views/agenda/hooks/useAgendaAppointments.ts");
  assert.doesNotMatch(timeline + hook, /\bHOURS\b|8 \* 60|i \+ 8/);
  assert.match(timeline, /assignLanes\(dayAppts\)/);
  assert.doesNotMatch(timeline, /absolute left-2 right-2/);
});

test("el cambio de estado fallido se muestra en línea y sin texto crudo del servidor", () => {
  const { ApiError } = load("src/infrastructure/http/api-error.ts");
  const { statusChangeErrorMessage, GENERIC_STATUS_CHANGE_ERROR } = load("src/modules/clinic/utils/status-change-error.ts");
  assert.equal(statusChangeErrorMessage(new ApiError(409, "La cita ya fue completada.", undefined, "APPOINTMENT_INVALID_TRANSITION")), "La cita ya fue completada.");
  assert.equal(statusChangeErrorMessage(new ApiError(500, "select * from Appointment failed")), GENERIC_STATUS_CHANGE_ERROR);
  assert.equal(statusChangeErrorMessage(new ApiError(0, "No se pudo conectar con la aplicación.")), GENERIC_STATUS_CHANGE_ERROR);
  assert.equal(statusChangeErrorMessage(new ApiError(422, "  ")), GENERIC_STATUS_CHANGE_ERROR);
  assert.equal(statusChangeErrorMessage(new Error("boom")), GENERIC_STATUS_CHANGE_ERROR);
  const sheet = read("src/modules/clinic/components/AppointmentDetailSheet.tsx");
  assert.doesNotMatch(sheet, /\balert\(/);
  assert.match(sheet, /role="alert"[^>]*>\s*\{statusError\}/);
});

test("HAG-159: la última cita cabe completa sin un scroll vertical interno al cruzar medianoche", () => {
  const { gridHeightPx, HOUR_ROW_PX, offsetPx, appointmentSpan } = layout;
  const hours = { startHour: 8, endHour: 24 };
  const last = apt("last", "23:55", "00:05");
  assert.equal(gridHeightPx(hours, []), 16 * HOUR_ROW_PX);
  assert.equal(gridHeightPx(hours, [last]), offsetPx(appointmentSpan(last).end, hours));
  assert.ok(gridHeightPx(hours, [last]) >= offsetPx(23 * 60 + 55, hours) + 44);
});

test("HAG-159: Feed y Grilla crecen dentro del único scroll vertical de AppShell", () => {
  const page = read("src/app/(platform)/agenda/page.tsx");
  const agenda = read("src/modules/clinic/views/Agenda.tsx");
  const timeline = read("src/modules/clinic/views/agenda/AgendaTimeline.tsx");
  const shell = read("src/shared/components/layout/app-shell.tsx");
  assert.match(shell, /<main[\s\S]*?overflow-y-auto/);
  assert.doesNotMatch(page + agenda + timeline, /\bh-full\b|overflow-y-auto/);
  assert.match(agenda, /<PullToRefresh[^>]*h-auto! shrink-0 overflow-visible!/);
  assert.match(timeline, /overflow-x-auto/);
  assert.match(timeline, /gridHeightPx\(hourRange, dayAppts\)/);
});
