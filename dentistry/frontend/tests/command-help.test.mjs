import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createSourceLoader } from "./support/load-source.mjs";

const load = createSourceLoader();
const { CATALOG, availableCommands, localCommand, filterCommands } = load("src/features/command-palette/command-catalog.ts");
const { COMMAND_REGISTRY } = load("src/features/command-palette/registry.ts");
const plan = { modules: ["commands", "agenda", "appointments", "patients", "payments", "services", "treatments", "odontogram"] };
const permissions = [...new Set(Object.values(CATALOG).flatMap(entry => entry.permissions)), "dentistry:treatments:read"];
const commands = availableCommands(plan, permissions);

test("IA-01 la ayuda reconoce frases completas, tildes y signos sin requerir permisos clínicos", () => {
  for (const text of ["¿QUÉ puedes hacer?", "que sabes hacer", "Cómo funcionas", "  Ayuda! ", "comandos",
    "mostrar comandos", "Qué opciones tengo", "cómo puedo utilizarte", "/help", "/ayuda"]) {
    assert.equal(localCommand(text, []), "help", text);
  }
  for (const text of ["Ayuda con la cita para Juan", "Abrir agenda del viernes", "Nueva cita para Ana", "Registrar paciente Juan", "Mi perfil de salud"]) {
    assert.equal(localCommand(text, commands), null, text);
  }
});

test("IA-02 los comandos del servidor tienen ejemplo, módulo y permiso en la ayuda", () => {
  const source = readFileSync(new URL("../../backend/src/modules/command/domain/command-catalog.ts", import.meta.url), "utf8");
  const backend = [...source.split("export const COMMAND_CATALOG:")[1].matchAll(/'([\w.-]+)': \{[^}]+?permission: '([^']+)',\s+module: '([^']+)'/g)];
  assert.deepEqual(backend.map(match => match[1]).sort(), Object.keys(COMMAND_REGISTRY).sort());
  for (const [, id, permission, module] of backend) {
    assert.ok(CATALOG[id].permissions.includes(permission), id);
    assert.ok(CATALOG[id].modules.includes(module), id);
    assert.ok(CATALOG[id].example && CATALOG[id].description && CATALOG[id].icon);
    assert.ok(commands.some(entry => entry.id === id));
  }
  assert.deepEqual(filterCommands(commands, "clinica historia").map(entry => entry.id), ["patient.health-profile"]);
  assert.equal(filterCommands(commands, "noexiste").length, 0);
});

test("IA-02 se respetan el plan, la búsqueda de pacientes, los tratamientos y las cotizaciones", () => {
  assert.deepEqual(availableCommands(null, permissions), []);
  assert.deepEqual(availableCommands({modules: null}, permissions), []);
  assert.deepEqual(availableCommands(plan, []).map(entry => entry.id), ["profile.open"]);
  for (const [missing, id] of [["patients:read", "patient.encounters"], ["treatments:read", "payment.register"],
    ["quotations:create", "quotation.new"], ["services:read", "quotation.new"], ["appointments:create", "appointment.create"]]) {
    const filtered = availableCommands(plan, permissions.filter(p => p !== "dentistry:" + missing));
    assert.ok(!filtered.some(entry => entry.id === id), id);
  }
  const restricted = availableCommands({modules: ["commands", "patients"]}, permissions);
  assert.equal(localCommand("Nueva cotización", restricted), "forbidden");
  assert.equal(localCommand("Ver agenda", restricted), "forbidden");
});

test("IA-03 todos los atajos se resuelven sin ambigüedades y solo abren páginas o formularios", () => {
  for (const entry of commands) {
    for (const alias of entry.aliases ?? []) {
      assert.equal(localCommand(alias, commands).id, entry.id);
      assert.ok(entry.href || ["agenda.show", "appointment.create", "patient.create", "quotation.find", "service.create"].includes(entry.id));
    }
  }
  assert.equal(localCommand("NUEVA COTIZACION", commands).href, "/services?newQuotation=1");
  assert.equal(localCommand("¿Abrir pacientes?", commands).href, "/patients");
  assert.equal(localCommand("Mi perfil", commands).href, "/my-profile");
  assert.equal(localCommand("Nueva cita", commands).id, "appointment.create");
});
