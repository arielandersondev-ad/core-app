import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createSourceLoader } from "./support/load-source.mjs";

test("HAG-159: la barra móvil presenta los destinos del sidebar según plan y permiso", () => {
  const session = { plan: { modules: null }, permissions: ["dentistry:branches:switch"] };
  const load = createSourceLoader({
    "./bottom-nav.module.css": { default: {} },
    "next/link": { default: "a" },
    "next/navigation": { usePathname: () => "/my-profile" },
    "@/infrastructure/auth/authenticated-session": { useAuthenticatedSession: () => session },
  });
  const { BottomNav } = load("src/shared/components/layout/bottom-nav.tsx");
  const { navItemsForPlan } = load("src/shared/components/layout/navigation.ts");
  for (const permissions of [session.permissions, []]) {
    session.permissions = permissions;
    const html = renderToStaticMarkup(createElement(BottomNav));
    const hrefs = [...html.matchAll(/href="([^"]+)"/g)].map((match) => match[1]);
    assert.deepEqual(hrefs, navItemsForPlan(session.plan, permissions).map((item) => item.href));
    assert.match(html, /aria-current="page"/);
    assert.match(html, /data-bubble="up"/);
    assert.match(html, /overflow-x-auto/);
  }
});

test("HAG-159: la cita mantiene el motivo una sola vez y reserva notas, teléfono y duración para la expansión", () => {
  const load = createSourceLoader({
    "@/modules/clinic/hooks": { usePractitionerLookup: () => () => null },
    "@/shared/components/ui/Icons": { Icons: {} },
    "@/features/clinical-encounter/components/appointment-encounter-actions": {},
    "./hooks/useAgendaAppointments": {
      formatLocalPhone: (value) => value,
      isAppointmentOverdue: () => true,
      timeToMinutes: (time) => Number(time.substring(0, 2)) * 60,
    },
  });
  const { AgendaAppointmentCard } = load("src/modules/clinic/views/agenda/AgendaAppointmentCard.tsx");
  const render = (isExpanded, notes = "Nota de prueba") => renderToStaticMarkup(createElement(AgendaAppointmentCard, {
    isExpanded,
    appointment: {
      personName: "Ana Ejemplo", personPhone: "75555555", status: "programada",
      reason: "Revisión", reasonLabel: "Revisión", notes, startTime: "08:00", endTime: "09:00",
    },
  }));
  const compact = render(false);
  assert.match(compact, /Ana Ejemplo/);
  assert.match(compact, /Por asignar/);
  assert.match(compact, /sr-only">, cita vencida/);
  assert.doesNotMatch(compact, /Nota de prueba|75555555|60 min|Confirmar/);
  const expanded = render(true);
  assert.match(expanded, /Nota de prueba/);
  assert.match(expanded, /75555555/);
  assert.match(expanded, /60 min/);
  assert.match(expanded, /Confirmar/);
  for (const html of [compact, expanded, render(true, "Revisión")]) {
    assert.equal(html.match(/Revisión/g)?.length, 1);
    assert.doesNotMatch(html, />\s*(Persona|Paciente|Vencida)\s*</);
  }
});

test("el detalle distingue al profesional real, una asignación histórica y una cita sin profesional", () => {
  const activeBranch = { id: "sucursal-norte", name: "Sucursal Norte" };
  const managePermission = "dentistry:appointments:manage";
  const session = { context: { activeBranch }, permissions: [] };
  const load = createSourceLoader({
    "@/modules/clinic/hooks": {
      useAppointmentDetail: () => ({}),
      usePractitionerLookup: () => (id) => !id ? null : {
        name: id === "odontologa" ? "Dra. Ana Ejemplo" : "Profesional asignado",
      },
    },
    "@/infrastructure/auth/authenticated-session": { useAuthenticatedSession: () => session },
    "@/shared/time/use-time-zone": { useTimeZoneResolver: () => () => "America/La_Paz" },
    "@/shared/components/ui": { BottomSheet: ({ children }) => children },
    "@/shared/components/ui/Icons": { Icons: {} },
    "@/modules/clinic/api/appointments": { MANAGE_APPOINTMENTS_PERMISSION: managePermission },
    "@/features/patient/services/patient.service": {},
    "@/features/clinical-encounter/components/appointment-encounter-actions": { AppointmentEncounterActions: () => null },
  });
  const { AppointmentDetailSheet } = load("src/modules/clinic/components/AppointmentDetailSheet.tsx");
  const render = (practitionerMembershipId, branchId = activeBranch.id, status = "CONFIRMED") => renderToStaticMarkup(createElement(AppointmentDetailSheet, {
    open: true,
    citaId: "cita",
    initialAppointment: {
      id: "cita", branchId, practitionerMembershipId, status, rowVersion: 1,
      scheduledStartAt: "2026-12-13T13:00:00Z", scheduledEndAt: "2026-12-13T13:30:00Z",
    },
  }));

  const assigned = render("odontologa");
  assert.match(assigned, /Dra\. Ana Ejemplo/);
  assert.match(assigned, /Sucursal Norte/);
  assert.doesNotMatch(assigned, /Editar cita/);
  session.permissions = [managePermission];
  assert.match(render(null), /Editar cita/);
  assert.doesNotMatch(render("odontologa", activeBranch.id, "IN_PROGRESS"), /Editar cita/);
  assert.doesNotMatch(assigned, /Odontólogo Responsable|Sillón Odontológico #1|Sucursal Principal/);
  assert.match(render("profesional-retirado"), /Profesional asignado/);
  assert.match(render(null), /Por asignar/);
  assert.doesNotMatch(render("odontologa", "otra-sucursal"), /Sucursal Norte/);
});
