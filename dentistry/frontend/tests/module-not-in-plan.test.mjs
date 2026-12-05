import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createSourceLoader } from "./support/load-source.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("HAG-112 helper: reconoce MODULE_NOT_IN_PLAN y elige el mensaje según haya plan", () => {
  const load = createSourceLoader();
  const { ApiError } = load("src/infrastructure/http/api-error.ts");
  const helper = load("src/shared/plan/module-not-in-plan.ts");

  const notInPlan = new ApiError(403, "x", ["x"], "MODULE_NOT_IN_PLAN");
  assert.equal(helper.isModuleNotInPlanError(notInPlan), true);
  assert.equal(helper.isModuleNotInPlanError(new ApiError(403, "x", ["x"], "FORBIDDEN")), false);
  assert.equal(helper.isModuleNotInPlanError(new Error("x")), false);
  assert.equal(helper.isModuleNotInPlanError(null), false);

  assert.equal(helper.moduleNotInPlanMessage(true), helper.MODULE_NOT_IN_PLAN_MESSAGE);
  assert.equal(helper.moduleNotInPlanMessage(false), helper.NO_ACTIVE_PLAN_MESSAGE);
});

test("HAG-112 reintentos: nunca se reintenta MODULE_NOT_IN_PLAN; red y 5xx una vez", () => {
  const load = createSourceLoader();
  const { ApiError } = load("src/infrastructure/http/api-error.ts");
  const { shouldRetryQuery } = load("src/shared/plan/module-not-in-plan.ts");

  assert.equal(shouldRetryQuery(0, new ApiError(403, "x", ["x"], "MODULE_NOT_IN_PLAN")), false);
  assert.equal(shouldRetryQuery(0, new ApiError(404, "x")), false);
  assert.equal(shouldRetryQuery(0, new ApiError(503, "x")), true);
  assert.equal(shouldRetryQuery(0, new ApiError(0, "x")), true);
  assert.equal(shouldRetryQuery(0, new Error("network")), true);
  assert.equal(shouldRetryQuery(1, new ApiError(503, "x")), false);
  assert.match(read("src/infrastructure/query/query-client.ts"), /retry: shouldRetryQuery/);
});

test("HAG-112 pantallas: agenda, dashboard, modal y ModuleGate usan el aviso compartido", () => {
  assert.match(read("src/modules/clinic/views/Agenda.tsx"), /isNotInPlan=\{isModuleNotInPlanError\(agenda\.error\)\}/);
  const timeline = read("src/modules/clinic/views/agenda/AgendaTimeline.tsx");
  assert.match(timeline, /if \(isNotInPlan\) return <ModuleNotInPlanNotice \/>/);

  const dashboard = read("src/features/dashboard/components/dashboard-page.tsx");
  assert.match(dashboard, /isModuleNotInPlanError\(appointmentsQuery\.error\)/);
  // El aviso solo reemplaza el widget de la agenda: el resto del dashboard sigue renderizando.
  assert.match(dashboard, /activePatientsQuery/);

  const modal = read("src/modules/clinic/components/CreateAppointmentModal.tsx");
  assert.match(modal, /isModuleNotInPlanError\(practitionersQuery\.error\) && <ModuleNotInPlanNotice compact \/>/);
  assert.match(modal, /isModuleNotInPlanError\(err\) && moduleNotInPlanMessage/);

  const gate = read("src/shared/components/layout/module-gate.tsx");
  assert.match(gate, /moduleNotInPlanMessage\(plan !== null\)/);
  assert.doesNotMatch(gate, /Tu organización no tiene un plan vigente/);
});
