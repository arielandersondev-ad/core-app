import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  isModuleEnabled,
  isSessionPlan,
  moduleForPath,
} from "../src/shared/plan/plan-access.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BASIC = {
  modules: ["patients", "agenda", "appointments", "procedures"],
  limits: { patients: 300, members: 2, branches: 1 },
};

test("Plan: habilita solo los módulos incluidos", () => {
  assert.equal(isModuleEnabled(BASIC, "agenda"), true);
  assert.equal(isModuleEnabled(BASIC, "payments"), false);
  assert.equal(isModuleEnabled({ ...BASIC, modules: null }, "payments"), true);
  assert.equal(isModuleEnabled(null, "agenda"), false);
  assert.equal(isModuleEnabled({ ...BASIC, modules: null }, "googleCalendar"), false);
  assert.equal(isModuleEnabled(BASIC, "googleCalendar"), false);
  assert.equal(isModuleEnabled({ ...BASIC, modules: [...BASIC.modules, "googleCalendar"] }, "googleCalendar"), true);
});

test("HAG-155 Plan: «Comandos de voz e IA» exige su función explícita", () => {
  assert.equal(isModuleEnabled({ ...BASIC, modules: null }, "commands"), false, "un plan antiguo no lo habilita");
  assert.equal(isModuleEnabled({ ...BASIC, modules: null }, "patients"), true);
  assert.equal(isModuleEnabled(BASIC, "commands"), false);
  assert.equal(isModuleEnabled({ ...BASIC, modules: [...BASIC.modules, "commands"] }, "commands"), true);
  assert.equal(isModuleEnabled(null, "commands"), false);
  // No tiene ruta propia: ninguna pantalla queda bloqueada por él.
  for (const pathname of ["/dashboard", "/patients", "/agenda", "/my-clinic", "/commands"]) {
    assert.notEqual(moduleForPath(pathname), "commands");
  }
});

test("Plan: asocia rutas de plataforma a su módulo", () => {
  assert.equal(moduleForPath("/dashboard"), "dashboard");
  assert.equal(moduleForPath("/patients/abc/clinical-encounters"), "patients");
  assert.equal(moduleForPath("/register-payment"), "payments");
  // HAG-100: Servicios e Inventario son pantallas en construcción, fuera del control por plan.
  assert.equal(moduleForPath("/inventory"), null);
  assert.equal(moduleForPath("/services"), null);
  assert.equal(moduleForPath("/patientsx"), null);
  assert.equal(moduleForPath("/login"), null);
});

test("Plan: valida el bloque plan de /auth/me", () => {
  assert.equal(isSessionPlan(BASIC), true);
  assert.equal(isSessionPlan(null), true);
  assert.equal(isSessionPlan({ modules: null, limits: { patients: null, members: null, branches: null } }), true);
  assert.equal(isSessionPlan(undefined), false);
  assert.equal(isSessionPlan({ modules: "x", limits: BASIC.limits }), false);
  assert.equal(isSessionPlan({ modules: null, limits: { patients: 0, members: null, branches: null } }), false);
  assert.equal(isSessionPlan({ modules: null, limits: { patients: 300, users: 2, branches: 1 } }), false);
});

test("Plan: la navegación y el shell filtran por plan", () => {
  const read = (file) => fs.readFileSync(path.join(root, "src/shared/components/layout", file), "utf8");
  // HAG-103: además del plan, el menú filtra los ítems que exigen un permiso ("Mi clínica").
  assert.match(read("app-sidebar.tsx"), /navItemsForPlan\(plan, session\.permissions\)/);
  assert.match(read("bottom-nav.tsx"), /navItemsForPlan\(plan, permissions\)/);
  assert.match(read("app-shell.tsx"), /<ModuleGate>/);
  const navigation = read("navigation.ts");
  for (const code of ["dashboard", "patients", "agenda"]) {
    assert.match(navigation, new RegExp(`module: "${code}"`));
  }
  // Tratamientos y pagos viven en la cuenta del paciente, no como secciones globales del menú.
  // HAG-100: Servicios e Inventario vuelven al menú como pantallas en construcción,
  // sin módulo del plan (no exponen datos) y con la insignia "Pronto".
  for (const code of ["treatments", "payments", "inventory", "services"]) {
    assert.doesNotMatch(navigation, new RegExp(`module: "${code}"`));
  }
  for (const href of ["/services", "/inventory"]) {
    assert.match(navigation, new RegExp(`module: null,\\s+label: "\\w+",\\s+href: "${href}"`));
  }
  assert.match(navigation, /item\.module === null \|\| isModuleEnabled/);
  assert.match(read("module-gate.tsx"), /find\(\(item\) => !item\.comingSoon\)/);
  assert.equal(fs.existsSync(path.join(root, "src/modules/clinic/views/Inventory.tsx")), false);
  for (const retired of [
    "src/modules/clinic/views/Services.tsx",
    "src/modules/clinic/views/ServiceFormModal.tsx",
    "src/modules/clinic/views/Treatments.tsx",
    "src/modules/clinic/api/services.ts",
    "src/modules/clinic/hooks/use-dental-services.ts",
  ]) {
    assert.equal(fs.existsSync(path.join(root, retired)), false, retired);
  }
});
