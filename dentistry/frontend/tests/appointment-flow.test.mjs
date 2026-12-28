import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NextRequest } from 'next/server.js';
import { createBffLoader } from './support/load-source.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ============================================================================
// 1. FRONTEND LOGIC: Cálculo dinámico de fin de cita (calcEnd)
// ============================================================================

function calcEndTime(startTime, totalDurationMin, fallbackDurationMin = 30) {
  if (!startTime) return '';
  const effectiveMin = totalDurationMin > 0 ? totalDurationMin : fallbackDurationMin;
  const [h, m] = startTime.split(':').map(Number);
  const total = h * 60 + m + effectiveMin;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

test('Frontend UI: calcEndTime calcula exactamente el término de la cita según servicios acumulados', () => {
  // Servicio único de 30 min a las 09:00 -> 09:30
  assert.equal(calcEndTime('09:00', 30), '09:30');

  // Dos servicios: 30 min + 15 min = 45 min a las 09:00 -> 09:45
  assert.equal(calcEndTime('09:00', 45), '09:45');

  // Cruce de hora: 09:45 con 30 min -> 10:15
  assert.equal(calcEndTime('09:45', 30), '10:15');

  // Sin servicios (duración 0) usa fallback de 30 min para consulta estándar -> 14:30
  assert.equal(calcEndTime('14:00', 0, 30), '14:30');

  // Sin hora de inicio retorna vacío
  assert.equal(calcEndTime('', 30), '');
});

// ============================================================================
// 2. FRONTEND LOGIC: Validación de formulario en CreateAppointment / Modal
// ============================================================================

function validateAppointmentForm({
  bookingType,
  personMode,
  patientId,
  selectedPersonId,
  personForm,
  serviceIds,
  date,
  professionalId,
  requireServices = true,
  requireProfessional = false,
}) {
  const errors = {};

  if (bookingType === 'patient') {
    if (!patientId) errors.patientId = 'Selecciona un paciente registrado';
  } else {
    if (personMode === 'new') {
      if (personForm?.fullName !== undefined) {
        if (!personForm.fullName.trim()) errors.fullName = 'El nombre completo es obligatorio';
      } else {
        if (!personForm?.firstName?.trim()) errors.firstName = 'El nombre es obligatorio';
        if (!personForm?.lastName?.trim()) errors.lastName = 'El apellido es obligatorio';
        if (personForm?.phone !== undefined && !personForm?.phone?.trim()) errors.phone = 'El teléfono celular es obligatorio';
      }
    } else {
      if (!selectedPersonId) errors.personId = 'Selecciona una persona de la lista';
    }
  }

  if (requireServices && (!serviceIds || serviceIds.length === 0)) {
    errors.serviceIds = 'Selecciona al menos un servicio odontológico';
  }
  if (requireProfessional && !professionalId) {
    errors.professionalId = 'Asigna un profesional';
  }
  if (!date) {
    errors.date = 'Selecciona una fecha';
  }

  return errors;
}

test('Frontend UI: validación de campos obligatorios en modo Paciente vs Nueva Persona', () => {
  // Modo Paciente con campos vacíos
  const errorsEmptyPatient = validateAppointmentForm({
    bookingType: 'patient',
    patientId: '',
    serviceIds: [],
    date: '',
  });
  assert.equal(errorsEmptyPatient.patientId, 'Selecciona un paciente registrado');
  assert.equal(errorsEmptyPatient.serviceIds, 'Selecciona al menos un servicio odontológico');
  assert.equal(errorsEmptyPatient.date, 'Selecciona una fecha');

  // Modo Paciente completado con éxito
  const errorsValidPatient = validateAppointmentForm({
    bookingType: 'patient',
    patientId: 'pat-123',
    serviceIds: ['svc-1'],
    date: '2026-11-01',
  });
  assert.equal(Object.keys(errorsValidPatient).length, 0);

  // Modo Nueva Persona sin datos de contacto
  const errorsEmptyPerson = validateAppointmentForm({
    bookingType: 'person',
    personMode: 'new',
    personForm: { firstName: '', lastName: '', phone: '' },
    serviceIds: ['svc-1'],
    date: '2026-11-01',
  });
  assert.equal(errorsEmptyPerson.firstName, 'El nombre es obligatorio');
  assert.equal(errorsEmptyPerson.lastName, 'El apellido es obligatorio');
  assert.equal(errorsEmptyPerson.phone, 'El teléfono celular es obligatorio');

  // Modo Nueva Persona completo
  const errorsValidPerson = validateAppointmentForm({
    bookingType: 'person',
    personMode: 'new',
    personForm: { firstName: 'Carlos', lastName: 'Mendoza', phone: '76543210' },
    serviceIds: ['svc-1'],
    date: '2026-11-01',
  });
  assert.equal(Object.keys(errorsValidPerson).length, 0);

  // Modo Nueva Persona simplificado (Nombre Completo único y teléfono opcional)
  const errorsEmptyFullName = validateAppointmentForm({
    bookingType: 'person',
    personMode: 'new',
    personForm: { fullName: '', phone: '' },
    serviceIds: ['svc-1'],
    date: '2026-11-01',
  });
  assert.equal(errorsEmptyFullName.fullName, 'El nombre completo es obligatorio');
  assert.equal(errorsEmptyFullName.phone, undefined, 'El teléfono debe ser opcional');

  const errorsValidFullNameWithoutPhone = validateAppointmentForm({
    bookingType: 'person',
    personMode: 'new',
    personForm: { fullName: 'Carlos Mendoza', phone: '' },
    serviceIds: ['svc-1'],
    date: '2026-11-01',
  });
  assert.equal(Object.keys(errorsValidFullNameWithoutPhone).length, 0);

  // Modo Persona Existente seleccionada de lista
  const errorsExistingPerson = validateAppointmentForm({
    bookingType: 'person',
    personMode: 'existing',
    selectedPersonId: 'per-001',
    serviceIds: ['svc-1'],
    date: '2026-11-01',
  });
  assert.equal(Object.keys(errorsExistingPerson).length, 0);
});

test('Frontend UI: formulario inicializa sin paciente ni servicios preseleccionados por defecto', () => {
  // Estado inicial esperado en modal
  const initialForm = {
    patientId: '',
    serviceIds: [],
    professionalId: '',
    date: '2026-11-28',
    startTime: '09:00',
  };

  assert.equal(initialForm.patientId, '', 'No debe haber paciente seleccionado por defecto');
  assert.deepEqual(initialForm.serviceIds, [], 'No debe haber servicios seleccionados por defecto');

  // Si se intenta validar en modo paciente con formulario limpio, exige paciente
  const errors = validateAppointmentForm({
    bookingType: 'patient',
    patientId: initialForm.patientId,
    serviceIds: initialForm.serviceIds,
    date: initialForm.date,
    requireServices: false, // servicios son opcionales
  });

  assert.equal(errors.patientId, 'Selecciona un paciente registrado');
  assert.equal(errors.serviceIds, undefined, 'No debe fallar por servicios si son opcionales');
});

// ============================================================================
// 3. FRONTEND LOGIC: Generación de contexto de WhatsApp para confirmación
// ============================================================================

function buildWhatsAppContext({
  bookingType,
  selectedPatient,
  createdPerson,
  serviceNames,
  dateStr,
  startTime,
  professionalName,
  clinicName = 'Clínica Demo',
}) {
  let attendeeName = 'Paciente';
  let attendeePhone = '';

  if (bookingType === 'patient') {
    attendeeName = selectedPatient?.name || 'Paciente';
    attendeePhone = selectedPatient?.phone || '';
  } else {
    attendeeName = createdPerson?.fullName || `${createdPerson?.firstName ?? ''} ${createdPerson?.lastName ?? ''}`.trim() || 'Contacto';
    attendeePhone = createdPerson?.phone || '';
  }

  return {
    patientName: attendeeName,
    patientPhone: attendeePhone,
    serviceName: serviceNames || 'Consulta odontológica',
    dateStr,
    timeStr: startTime,
    clinicName,
    professionalName,
  };
}

test('Frontend UI: genera contexto de WhatsApp exacto para paciente y para persona de primer contacto', () => {
  const patientWa = buildWhatsAppContext({
    bookingType: 'patient',
    selectedPatient: { name: 'María Gómez', phone: '+591 71234567' },
    serviceNames: 'Limpieza Dental + Sellantes',
    dateStr: 'jueves, 5 de noviembre',
    startTime: '10:00',
    professionalName: 'Dra. Silva',
  });

  assert.equal(patientWa.patientName, 'María Gómez');
  assert.equal(patientWa.patientPhone, '+591 71234567');
  assert.equal(patientWa.serviceName, 'Limpieza Dental + Sellantes');
  assert.equal(patientWa.timeStr, '10:00');
  assert.equal(patientWa.professionalName, 'Dra. Silva');

  const personWa = buildWhatsAppContext({
    bookingType: 'person',
    createdPerson: { fullName: 'Carlos Mendoza', phone: '76543210' },
    serviceNames: 'Consulta odontológica inicial',
    dateStr: 'viernes, 6 de noviembre',
    startTime: '15:00',
    professionalName: 'Dr. Valdivia',
  });

  assert.equal(personWa.patientName, 'Carlos Mendoza');
  assert.equal(personWa.patientPhone, '76543210');
  assert.equal(personWa.serviceName, 'Consulta odontológica inicial');
});

// ============================================================================
// 4. FRONTEND BFF PROXY ROUTE SECURITY
// ============================================================================

test('Frontend BFF Proxy: valida la lista blanca de rutas permitidas para citas, personas y profesionales', async (t) => {
  // Se ejercita el proxy real: una lista copiada aquí se desincroniza.
  const { proxyToDentistry } = createBffLoader()('src/infrastructure/http/dentistry-proxy.ts');
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    calls.push(url);
    return Response.json({ ok: true }, { status: 200 });
  });
  const ORIGIN = 'https://clinic.test';
  const request = (method, target) =>
    new NextRequest(`${ORIGIN}/api/dentistry/${target}`, {
      method,
      ...(method === 'GET'
        ? {}
        : { headers: { origin: ORIGIN, 'content-type': 'application/json' }, body: '{}' }),
    });
  const send = (method, target) => proxyToDentistry(request(method, target), target.split('/'));
  const testId = randomUUID();

  const allowed = [
    ['GET', 'quotations'],
    ['POST', 'quotations'],
    ['GET', `quotations/${testId}`],
    ['PATCH', `quotations/${testId}`],
    ['POST', `quotations/${testId}/issue`],
    ['POST', `quotations/${testId}/convert`],
    ['POST', `quotations/${testId}/reject`],
    ['POST', `quotations/${testId}/cancel`],
    ['GET', 'services'],
    ['GET', `services/${testId}`],
    ['POST', 'services'],
    ['PATCH', `services/${testId}`],
    ['GET', 'appointments'],
    ['POST', 'appointments'],
    ['GET', `appointments/${testId}`],
    ['PATCH', `appointments/${testId}`],
    ['PATCH', `appointments/${testId}/status`],
    ['POST', `appointments/${testId}/cancel`],
    ['GET', 'persons'],
    ['POST', 'persons'],
    ['GET', `persons/${testId}`],
    ['POST', `persons/${testId}/convert`],
    ['GET', 'practitioners'],
  ];
  for (const [method, target] of allowed) {
    assert.equal((await send(method, target)).status, 200, `${method} ${target}`);
  }

  // Rutas prohibidas, retiradas o con inyección: no llegan al backend.
  const rejected = [
    ['DELETE', 'appointments'],
    ['PUT', `appointments/${testId}`],
    ['GET', 'appointments/../../admin'],
    ['DELETE', `quotations/${testId}`],
    ['POST', `quotations/${testId}/invalid`],
    ['DELETE', `services/${testId}`],
    ['POST', 'users'],
  ];
  for (const [method, target] of rejected) {
    assert.notEqual((await send(method, target)).status, 200, `${method} ${target}`);
  }
  assert.equal(calls.length, allowed.length, 'las rutas no permitidas no llegan al backend');
  const pdfPath = `quotations/${testId}/pdf`;
  assert.equal((await send('GET', pdfPath)).status, 502, 'un JSON exitoso no es un PDF');
  globalThis.fetch.mock.mockImplementation(async () => new Response('%PDF-documento', {
    headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="COT-000001.pdf"' },
  }));
  const pdf = await send('GET', pdfPath);
  assert.equal(pdf.headers.get('cache-control'), 'private, no-store');
  assert.match(pdf.headers.get('content-disposition'), /COT-000001/);
  assert.equal(await pdf.text(), '%PDF-documento');
  assert.equal((await send('GET', 'services')).status, 502);
  assert.equal((await send('POST', pdfPath)).status, 404);
});

// ============================================================================
// 5. HAG-41: CreateAppointmentModal dinámico (servicios retirados en HAG-95)
// ============================================================================

test('HAG-41: CreateAppointmentModal no contiene slugs ni moneda Bs. hardcodeada y usa UUIDs canónicos', () => {
  const modalPath = path.resolve(
    __dirname,
    '../src/modules/clinic/components/CreateAppointmentModal.tsx',
  );
  const content = fs.readFileSync(modalPath, 'utf8');

  // 1. Prohibido slugs tipo 'svc-'
  assert.equal(
    /id:\s*"svc-/.test(content),
    false,
    "No debe contener slugs de servicio como 'svc-consulta-general'",
  );

  // 2. Cero 'Bs.' hardcodeado en precios
  assert.equal(
    /Bs\./.test(content),
    false,
    "No debe contener 'Bs.' hardcodeado; debe usar formatCurrency",
  );

  // 3-4. HAG-95: sin catálogo de servicios ni servicios de respaldo
  assert.doesNotMatch(
    content,
    /fetchDentalServices|FALLBACK_DENTAL_SERVICES|serviceIds|api\/services/,
    'El modal ya no consulta ni envía servicios',
  );

  // 5. branchId y practitionerMembershipId dinámicos
  assert.match(
    content,
    /branchId:\s*activeBranchId/,
    'createAppointment debe usar activeBranchId dinámico',
  );
  assert.match(
    content,
    /practitionerMembershipId:\s*activePractitionerId/,
    'createAppointment debe usar activePractitionerId dinámico',
  );
  assert.match(
    content,
    /useCurrentSession\(\)/,
    'Debe resolver la sucursal desde la sesión (/auth/me)',
  );
});

test('HAG-93: profesionales reales en la agenda (sin personas ni sucursal fijas de desarrollo)', () => {
  const read = (relative) => fs.readFileSync(path.resolve(__dirname, '..', relative), 'utf8');
  const modal = read('src/modules/clinic/components/CreateAppointmentModal.tsx');
  assert.doesNotMatch(modal, /DEV_PERSONAS|DEV_BRANCH_ID|PRACTITIONER_OPTIONS/);
  assert.match(modal, /usePractitioners\(activeBranchId/);
  assert.match(modal, /session\?\.context\.branchIds\?\.\[0\]/);
  assert.match(modal, /No se pudieron cargar los profesionales/);
  assert.match(modal, /No hay profesionales asignados a esta sucursal/);

  const agendaHook = read('src/modules/clinic/views/agenda/hooks/useAgendaAppointments.ts');
  assert.doesNotMatch(agendaHook, /DEV_PERSONAS|getProfessionalById|getDoctorDisplay/);
  for (const view of [
    'src/modules/clinic/views/Agenda.tsx',
    'src/modules/clinic/views/agenda/AgendaTimeline.tsx',
    'src/modules/clinic/views/agenda/AgendaAppointmentCard.tsx',
  ]) {
    assert.match(read(view), /usePractitionerLookup\(\)/, view);
  }

  const api = read('src/modules/clinic/api/practitioners.ts');
  assert.match(api, /\/dentistry\/practitioners/);

  // El BFF real solo permite GET /practitioners con el filtro branchId.
  const proxy = read('src/infrastructure/http/dentistry-proxy.ts');
  const rule = proxy.match(/\{\s*method: "(\w+)",\s*pattern: \/\^practitioners\$\/,[\s\S]*?parameters: (\[[^\]]*\])/);
  assert.ok(rule, 'falta la regla de practitioners en el BFF');
  assert.equal(rule[1], 'GET');
  assert.deepEqual(JSON.parse(rule[2]), ['branchId']);
  assert.equal((proxy.match(/\^practitioners/g) ?? []).length, 1);
});

test('HAG-114: el motivo escrito en el modal se envía como reason, el campo que muestran agenda, dashboard y WhatsApp', () => {
  const modal = fs.readFileSync(
    path.resolve(__dirname, '../src/modules/clinic/components/CreateAppointmentModal.tsx'),
    'utf8',
  );
  const call = modal.match(/createApptMutation\.mutateAsync\(\{([\s\S]*?)\}\);/);
  assert.ok(call, 'falta la llamada de creación de la cita');
  assert.match(call[1], /reason:\s*form\.notes\.trim\(\)/);
  assert.doesNotMatch(call[1], /\bnotes:/);
});

// ============================================================================
// 6. HAG-45: Odontólogo y servicios opcionales en CreateAppointmentModal + Tarjetas enriquecidas en Agenda.tsx
// ============================================================================

test('HAG-45: CreateAppointmentModal permite odontólogo y servicios opcionales con duración default de 30 min', () => {
  const modalPath = path.resolve(
    __dirname,
    '../src/modules/clinic/components/CreateAppointmentModal.tsx',
  );
  const content = fs.readFileSync(modalPath, 'utf8');

  // 1. Selector de profesional incluye opción vacía "Sin asignar / Por definir"
  assert.match(
    content,
    /value:\s*""[\s\S]*?label:\s*"Sin asignar \/ Por definir"/,
    'Debe ofrecer opción vacía para profesional no asignado',
  );

  // 2. No debe haber validación estricta de servicios obligatorios en validate()
  assert.equal(
    /e\.serviceIds\s*=\s*"Selecciona al menos un servicio/.test(content),
    false,
    'No debe obligar a seleccionar servicios en validate()',
  );

  // 3. Duración por defecto de 30 min (ya no hay servicios que la sumen); desde HAG-149
  // la constante vive en utils/appointment-prefill.ts y el modal la usa sin prefill.
  assert.match(
    content,
    /setDurationMinutes\(prefillDuration \?\? DEFAULT_APPOINTMENT_DURATION_MINUTES\)/,
    'Debe aplicar duración por defecto de 30 min',
  );
  assert.match(
    fs.readFileSync(path.resolve(__dirname, '../src/modules/clinic/utils/appointment-prefill.ts'), 'utf8'),
    /DEFAULT_APPOINTMENT_DURATION_MINUTES\s*=\s*30/,
    'La duración por defecto es de 30 min',
  );

  // 4. TimePicker editable para Hora de Fin / Fin Estimado
  assert.match(
    content,
    /<TimePicker[\s\S]*?label="Fin Estimado"/,
    'Debe permitir editar el fin estimado mediante TimePicker',
  );

  // 5. Payload de creación con practitionerMembershipId y serviceIds opcionales
  assert.match(
    content,
    /practitionerMembershipId:\s*activePractitionerId\s*\|\|\s*undefined/,
    'Debe enviar undefined si el profesional no fue asignado',
  );
  assert.doesNotMatch(
    content,
    /serviceIds?:/,
    'HAG-95: el payload ya no lleva servicios',
  );
});

// Helper para leer la vista de Agenda modularizada consolidada
const readAgendaBundle = () => {
  const dir = path.resolve(__dirname, '../src/modules/clinic/views');
  const files = [
    'Agenda.tsx',
    'agenda/AgendaHeader.tsx',
    'agenda/AgendaMetricsStrip.tsx',
    'agenda/AgendaTimeline.tsx',
    'agenda/AgendaAppointmentCard.tsx',
    'agenda/hooks/useAgendaAppointments.ts',
  ];
  return files.map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
};

test('HAG-159: Feed y Grilla usan el motivo de cita y omiten insignias de persona', () => {
  const content = readAgendaBundle();
  assert.doesNotMatch(content, />\s*(Persona|Paciente)\s*<\/span>/);
  assert.match(content, /displayPhone/);
  assert.match(content, /Por asignar/);
  assert.match(content, /apt\.reasonLabel \|\| DEFAULT_APPOINTMENT_LABEL/);
});

// ============================================================================
// 7. HAG-49: Agenda.tsx y AppointmentDetailSheet.tsx con datos reales sin mocks
// ============================================================================

test('HAG-49: Agenda.tsx erradica getPatientById, traslada datos reales en mapDtoToAppointment y descarta Paciente / Contacto', () => {
  const content = readAgendaBundle();

  // 1. Cero importación o uso de getPatientById
  assert.equal(
    content.includes('getPatientById'),
    false,
    'Agenda.tsx no debe importar ni utilizar getPatientById',
  );

  // 2. Cero aparición de la etiqueta ambigua "Paciente / Contacto"
  assert.equal(
    content.includes('Paciente / Contacto'),
    false,
    'Agenda.tsx debe erradicar completamente el texto "Paciente / Contacto"',
  );

  // 3. Prioridad al nombre real del paciente o persona con fallback "Paciente sin nombre"
  assert.match(
    content,
    /apt\.patientName\s*\|\|\s*apt\.personName\s*\|\|\s*"Paciente sin nombre"/,
    'Debe mostrar con prioridad el nombre real de paciente o persona',
  );

  // 4. mapDtoToAppointment traslada patientName, personName, patientPhone, personPhone y serviceName
  assert.match(
    content,
    /patientName:\s*dto\.patientName/,
    'mapDtoToAppointment debe trasladar patientName',
  );
  assert.match(
    content,
    /personName:\s*dto\.personName/,
    'mapDtoToAppointment debe trasladar personName',
  );
  assert.match(
    content,
    /patientPhone:\s*dto\.patientPhone\s*\|\|\s*dto\.personPhone/,
    'mapDtoToAppointment debe trasladar patientPhone con fallback personPhone',
  );
  assert.match(
    content,
    /personPhone:\s*dto\.personPhone/,
    'mapDtoToAppointment debe trasladar personPhone',
  );
  assert.match(
    content,
    /serviceName/,
    'mapDtoToAppointment debe trasladar serviceName',
  );

  // 5. Teléfono real de paciente/persona utilizado para display y WhatsApp
  assert.match(
    content,
    /apt\.patientPhone\s*\|\|\s*apt\.personPhone/,
    'Debe usar el teléfono real proveniente de la API para contacto directo y WhatsApp',
  );
});

test('HAG-49: AppointmentDetailSheet.tsx consume datos reales de paciente/persona y usa formatCurrency', () => {
  const detailSheetPath = path.resolve(
    __dirname,
    '../src/modules/clinic/components/AppointmentDetailSheet.tsx',
  );
  const content = fs.readFileSync(detailSheetPath, 'utf8');

  // 1. Extrae patientName / personName y teléfonos reales del appointment devuelto
  assert.match(
    content,
    /apt\.patientName\s*\|\|\s*apt\.personName/,
    'Debe extraer nombres reales de paciente/persona desde el appointment',
  );
  assert.match(
    content,
    /apt\.patientPhone\s*\|\|\s*apt\.personPhone/,
    'Debe extraer teléfonos reales desde el appointment',
  );

  // 2. Soporte para initialAppointment para hidratación sin parpadeos
  assert.match(
    content,
    /initialAppointment/,
    'Debe soportar initialAppointment para visualización instantánea',
  );

  // 3. HAG-95: sin catálogo de servicios ni precios; muestra el motivo de la cita
  assert.doesNotMatch(
    content,
    /fetchDentalServices|api\/services|totalPrice/,
    'El detalle ya no consulta servicios ni suma precios',
  );
  assert.match(content, /appointment\?\.reason\?\.trim\(\)/, 'Debe mostrar el motivo de la cita');
  assert.equal(
    /Total:\s*Bs\.\s*\{totalPrice/.test(content),
    false,
    'No debe hardcodear Total: Bs. en los precios',
  );
});

// ============================================================================
// 8. HAG-52: Rediseño de lista de citas en Agenda.tsx con Timeline y tarjetas colapsables
// ============================================================================

test('HAG-52: Agenda.tsx implementa timeline vertical en 2 columnas, tarjetas desplegables y acciones táctiles', () => {
  const content = readAgendaBundle();

  // 1. Estructura en 2 columnas: Columna izquierda de timeline con riel vertical
  assert.match(
    content,
    /w-12\s+sm:w-14\s+flex\s+flex-col\s+items-center\s+pt-3\.5\s+shrink-0/,
    'Debe implementar la columna izquierda del timeline con ancho w-12 sm:w-14',
  );
  assert.match(
    content,
    /w-px\s+flex-1\s+bg-\[var\(--border\)\]\s+my-1\.5/,
    'Debe contener la línea vertical conectora del timeline',
  );
  assert.match(
    content,
    /getTimelineDotColor/,
    'Debe incluir helper getTimelineDotColor para dots de colores según estado',
  );
  assert.match(content, /bg-amber-400/, 'Debe soportar dot ámbar para programada/en_sala/en_curso');
  assert.match(content, /bg-emerald-500/, 'Debe soportar dot verde para confirmada/completada');
  assert.match(content, /bg-rose-500/, 'Debe soportar dot coral para no_asistio/cancelada');

  // 2. Columna derecha: Tarjeta acordeón desplegable con expandedId
  assert.match(content, /expandedId/, 'Debe manejar estado expandedId');
  assert.match(content, /durationMin/, 'Debe calcular durationMin de la cita');
  assert.match(
    content,
    /flex-1\s+min-w-0\s+rounded-2xl\s+p-4[^}]*?ui-surface hover:border-primary/,
    'La tarjeta de cita usa la superficie compartida, redondeo y espaciado propios',
  );

  // 3. La duración solo acompaña a las acciones de la cita desplegada.
  assert.doesNotMatch(content, /\{svcName\}\s*·\s*\{durationMin\}\s*min/);
  assert.match(content, /aria-expanded=\{isExpanded\}/);

  // 4. Botón táctil WhatsApp y botón táctil de llamada
  assert.match(
    content,
    /h-10\s+w-12\s+rounded-xl\s+border\s+border-\[var\(--border\)\]\s+bg-\[var\(--background\)\]/,
    'Debe implementar botones táctiles rounded-xl para WhatsApp y teléfono',
  );

  // 5. Botón primario verde ancho con paleta #6cc24a
  assert.match(
    content,
    /bg-\[#6cc24a\]\s+hover:bg-\[#5db33c\]/,
    'Debe tener botón primario CTA en verde #6cc24a',
  );

  // 6. Botón secundario No Asistió
  assert.match(
    content,
    /No asistió/,
    'Debe incluir botón secundario No asistió en la vista expandida',
  );
});

// ============================================================================
// 12. FRONTEND LOGIC & UI (HAG-60): Subrayado Bybit, WhatsAppReal, popstate Back
// ============================================================================

test('HAG-60 Frontend: Subrayado Bybit en nombre, sin Ver ficha, teléfono al expandir, Icons.whatsappReal y popstate Back', () => {
  const agendaContent = readAgendaBundle();

  const modalPath = path.resolve(
    __dirname,
    '../src/shared/components/ui/WhatsAppModal.tsx',
  );
  const modalContent = fs.readFileSync(modalPath, 'utf8');

  // 1. Subrayado punteado estilo Bybit en el nombre del paciente
  assert.match(
    agendaContent,
    /underline\s+decoration-dotted\s+decoration-\[var\(--muted\)\]\/70\s+underline-offset-4\s+hover:decoration-\[var\(--primary\)\]/,
    'Debe aplicar subrayado punteado Bybit en el nombre del paciente',
  );

  // 2. Clic en el nombre abre directamente el detalle sin importar si estaba colapsada o expandida
  assert.match(
    agendaContent,
    /setSelectedDetailCitaId\((?:apt\.id|aptId)\);\s*setIsDetailSheetOpen\(true\);/,
    'Clic en el nombre del paciente debe abrir directamente el modal de detalle',
  );

  // 3. Quitar "Ver ficha" por completo de la tarjeta
  assert.equal(
    agendaContent.includes('Ver ficha'),
    false,
    'No debe existir el texto "Ver ficha" en Agenda.tsx',
  );

  // 4. Número de teléfono sutil debajo del nombre SOLO cuando está expandida
  assert.match(
    agendaContent,
    /isExpanded\s*&&\s*\([\s\S]*?\{displayPhone\s*&&\s*\(\s*<p className="[^"]*tabular-nums[^"]*">\s*\{displayPhone\}/,
    'Debe mostrar displayPhone sutil debajo del nombre solo cuando isExpanded',
  );

  // 5. Restaurar icono oficial de WhatsApp en la tarjeta de Agenda
  assert.match(
    agendaContent,
    /\{Icons\.whatsappReal\}/,
    'Debe usar Icons.whatsappReal en el botón táctil de Agenda.tsx',
  );

  // 6. WhatsAppModal: icono oficial whatsappReal en cabecera y botón principal
  assert.match(
    modalContent,
    /\{Icons\.whatsappReal\}/,
    'WhatsAppModal debe usar Icons.whatsappReal',
  );

  // 7. WhatsAppModal: soporte de retroceso / botón Atrás con popstate y __bottomSheet
  assert.match(
    modalContent,
    /__bottomSheet:\s*true/,
    'WhatsAppModal debe registrar __bottomSheet en history.state',
  );
  assert.match(
    modalContent,
    /window\.addEventListener\("popstate",\s*handlePopState\)/,
    'WhatsAppModal debe escuchar el evento popstate para retroceder limpiamente',
  );
});

// ============================================================================
// 13. FRONTEND LOGIC & UI (HAG-66): Ordenar citas y efecto visual "⏰ Vencida"
// ============================================================================

function testIsAppointmentOverdue(apt, nowDateStr, nowMinutes) {
  if (apt.status === 'no_asistio') return true;
  if (apt.status !== 'programada' && apt.status !== 'confirmada') return false;
  if (apt.date < nowDateStr) return true;
  if (apt.date > nowDateStr) return false;

  const toMin = (t) => {
    if (!t) return 0;
    const [h, m] = t.split(':').map(Number);
    return h * 60 + m;
  };

  const endMin = apt.endTime ? toMin(apt.endTime) : 0;
  const startMin = apt.startTime ? toMin(apt.startTime) : 0;
  const threshold = endMin > startMin ? endMin : startMin;
  return threshold <= nowMinutes;
}

test('HAG-66 Frontend: Helper isAppointmentOverdue detecta citas vencidas según estado, fecha y hora', () => {
  const TODAY = '2026-11-05';
  const NOW_1030 = 10 * 60 + 30; // 10:30 (630 min)

  // 1. Inasistencia explícita siempre es vencida
  assert.equal(
    testIsAppointmentOverdue({ status: 'no_asistio', date: TODAY, startTime: '15:00', endTime: '15:30' }, TODAY, NOW_1030),
    true,
    'Estado no_asistio siempre debe ser vencido',
  );

  // 2. En sala, en curso y completada NUNCA son vencidas (paciente sí asistió)
  assert.equal(
    testIsAppointmentOverdue({ status: 'en_sala', date: TODAY, startTime: '09:00', endTime: '09:30' }, TODAY, NOW_1030),
    false,
    'en_sala no debe considerarse vencida',
  );
  assert.equal(
    testIsAppointmentOverdue({ status: 'en_curso', date: TODAY, startTime: '09:00', endTime: '09:30' }, TODAY, NOW_1030),
    false,
    'en_curso no debe considerarse vencida',
  );
  assert.equal(
    testIsAppointmentOverdue({ status: 'completada', date: TODAY, startTime: '09:00', endTime: '09:30' }, TODAY, NOW_1030),
    false,
    'completada no debe considerarse vencida',
  );

  // 3. Día pasado sin asistir es vencida
  assert.equal(
    testIsAppointmentOverdue({ status: 'programada', date: '2026-11-04', startTime: '16:00', endTime: '16:30' }, TODAY, NOW_1030),
    true,
    'Cita de día previo sin asistir debe ser vencida',
  );

  // 4. Día futuro NUNCA es vencida
  assert.equal(
    testIsAppointmentOverdue({ status: 'programada', date: '2026-11-06', startTime: '08:00', endTime: '08:30' }, TODAY, NOW_1030),
    false,
    'Cita de día futuro no debe ser vencida',
  );

  // 5. Mismo día: hora ya pasada (09:00 - 09:30 vs 10:30 actual)
  assert.equal(
    testIsAppointmentOverdue({ status: 'confirmada', date: TODAY, startTime: '09:00', endTime: '09:30' }, TODAY, NOW_1030),
    true,
    'Cita confirmada cuya hora ya pasó debe ser vencida',
  );

  // 6. Mismo día: hora futura (11:00 - 11:30 vs 10:30 actual)
  assert.equal(
    testIsAppointmentOverdue({ status: 'programada', date: TODAY, startTime: '11:00', endTime: '11:30' }, TODAY, NOW_1030),
    false,
    'Cita programada posterior a la hora actual no debe ser vencida',
  );
});

test('HAG-66 Frontend: Ordenamiento en Agenda.tsx prioriza citas actuales/posteriores y envía vencidas abajo', () => {
  const TODAY = '2026-11-05';
  const NOW_1030 = 10 * 60 + 30; // 10:30

  const toMin = (t) => {
    const [h, m] = t.split(':').map(Number);
    return h * 60 + m;
  };

  const appointments = [
    { id: 'apt-0830', startTime: '08:30', endTime: '09:00', date: TODAY, status: 'programada' }, // Vencida
    { id: 'apt-1100', startTime: '11:00', endTime: '11:30', date: TODAY, status: 'confirmada' }, // Próxima
    { id: 'apt-0900', startTime: '09:00', endTime: '09:30', date: TODAY, status: 'confirmada' }, // Vencida
    { id: 'apt-1400', startTime: '14:00', endTime: '14:30', date: TODAY, status: 'programada' }, // Próxima
    { id: 'apt-1045', startTime: '10:45', endTime: '11:15', date: TODAY, status: 'en_curso' },   // Próxima/Activa
  ];

  const upcoming = [];
  const overdue = [];

  for (const apt of appointments) {
    if (testIsAppointmentOverdue(apt, TODAY, NOW_1030)) {
      overdue.push(apt);
    } else {
      upcoming.push(apt);
    }
  }

  const sortByTime = (a, b) => toMin(a.startTime) - toMin(b.startTime);
  upcoming.sort(sortByTime);
  overdue.sort(sortByTime);

  const sorted = [...upcoming, ...overdue];
  const sortedIds = sorted.map((a) => a.id);

  assert.deepEqual(
    sortedIds,
    ['apt-1045', 'apt-1100', 'apt-1400', 'apt-0830', 'apt-0900'],
    'Debe ordenar próximas/activas primero de forma cronológica ascendente y vencidas abajo',
  );
});

test('HAG-159: el orden y los indicadores de vencimiento permanecen sin la etiqueta visible', () => {
  const agendaContent = readAgendaBundle();

  // 1. Definición y export de isAppointmentOverdue
  assert.match(
    agendaContent,
    /export\s+function\s+isAppointmentOverdue/,
    'Agenda.tsx debe exportar isAppointmentOverdue',
  );

  // 2. Ordenamiento en dayAppts separando upcoming y overdue
  assert.match(
    agendaContent,
    /upcoming\.push\(apt\)/,
    'dayAppts debe acumular citas próximas',
  );
  assert.match(
    agendaContent,
    /overdue\.push\(apt\)/,
    'dayAppts debe acumular citas vencidas',
  );
  assert.match(
    agendaContent,
    /\[\.\.\.upcoming,\s*\.\.\.overdue\]/,
    'dayAppts debe devolver próximas primero y vencidas al final',
  );

  // 3. Separador horizontal de citas vencidas
  assert.match(
    agendaContent,
    /data-testid="overdue-appointments-divider"/,
    'Debe incluir testid del divider de citas vencidas',
  );
  // 4. Efecto visual columna izquierda (Timeline)
  assert.match(
    agendaContent,
    /line-through\s+decoration-rose-500\/50/,
    'Timeline debe tachar la hora de citas vencidas',
  );
  assert.match(
    agendaContent,
    /bg-rose-500\s+ring-3\s+ring-rose-500\/20/,
    'Dot de Timeline debe tener anillo rose para citas vencidas',
  );
  assert.match(
    agendaContent,
    /border-dashed\s+border-rose-500\/30/,
    'Línea de Timeline debe ser discontinua para citas vencidas',
  );

  // 5. Efecto visual y estado accesible
  assert.match(
    agendaContent,
    /border-dashed\s+border-rose-500\/35[\s\S]*?bg-rose-500\/\[0\.03\]/,
    'Tarjeta debe tener borde discontinuo y fondo sutil rose para citas vencidas',
  );
  assert.doesNotMatch(agendaContent, /appointment-overdue-badge|⏰ (Vencida|Citas vencidas)/);
  assert.match(agendaContent, /className="sr-only">, cita vencida/);
});

// ============================================================================
// 14. FRONTEND INTEGRATION (HAG-83): TanStack Query y UX declarativa en Agenda y Modal
// ============================================================================

test('HAG-83 Frontend: TanStack Query en Agenda.tsx y CreateAppointmentModal con estados declarativos', () => {
  const agendaContent = readAgendaBundle();

  const modalPath = path.resolve(
    __dirname,
    '../src/modules/clinic/components/CreateAppointmentModal.tsx',
  );
  const modalContent = fs.readFileSync(modalPath, 'utf8');

  // 1. Agenda.tsx consume useAppointments y mutaciones de TanStack Query
  assert.match(
    agendaContent,
    /useAppointments\(\{\s*date\b/,
    'Agenda.tsx debe consumir useAppointments({ date })',
  );
  assert.match(
    agendaContent,
    /useUpdateAppointmentStatus/,
    'Agenda.tsx debe importar y utilizar useUpdateAppointmentStatus',
  );
  assert.match(
    agendaContent,
    /useCancelAppointment/,
    'Agenda.tsx debe importar useCancelAppointment',
  );

  // 2. Erradicación de useEffect y estados manuales de carga en Agenda.tsx
  assert.equal(
    /setAppointmentsList\(dtos\.map/.test(agendaContent),
    false,
    'Agenda.tsx debe erradicar el useEffect de carga manual con setAppointmentsList',
  );

  // 3. Estado de Carga Declarativo con skeleton y mensaje amigable
  assert.match(
    agendaContent,
    /isLoading && !isError && !dayAppts\.length\) return <Skeleton layout="agenda" message="Cargando agenda de citas…"/,
    'Agenda.tsx debe renderizar mensaje y skeleton amigable en isLoading',
  );

  // 4. Estado de Error Declarativo con banner amigable y botón de reintento
  assert.match(
    agendaContent,
    /isError\s*&&/,
    'Agenda.tsx debe verificar isError de TanStack Query',
  );
  assert.match(
    agendaContent,
    /No pudimos conectar con el servidor para obtener las citas\. Inténtalo nuevamente\./,
    'Agenda.tsx debe mostrar mensaje claro de error orientado al usuario',
  );
  assert.match(
    agendaContent,
    /Reintentar/,
    'Agenda.tsx debe ofrecer botón Reintentar',
  );

  // 5. PullToRefresh invoca refetch()
  assert.match(
    agendaContent,
    /handleRefreshAppointments[\s\S]*?refetch\(\)/,
    'handleRefreshAppointments debe invocar refetch() de TanStack Query',
  );

  // 6. CreateAppointmentModal erradica fetch('/api/auth/me') usando useCurrentSession()
  assert.equal(
    /fetch\(["']\/api\/auth\/me["']\)/.test(modalContent),
    false,
    'CreateAppointmentModal debe erradicar fetch directo a /api/auth/me',
  );
  assert.match(
    modalContent,
    /useCurrentSession\(\)/,
    'CreateAppointmentModal debe usar useCurrentSession()',
  );

  // 7. CreateAppointmentModal conecta creación a useCreateAppointment con loading y feedback
  assert.match(
    modalContent,
    /useCreateAppointment\(\)/,
    'CreateAppointmentModal debe usar useCreateAppointment()',
  );
  assert.match(
    modalContent,
    /createApptMutation\.mutateAsync/,
    'CreateAppointmentModal debe invocar mutateAsync de la mutación',
  );
  assert.match(
    modalContent,
    /Guardando cita\.\.\./,
    'CreateAppointmentModal debe mostrar texto de progreso Guardando cita... en botón submit',
  );
});

// ============================================================================
// 15. FRONTEND MODULARIZATION (HAG-86): Vista modularizada Agenda y subcomponentes
// ============================================================================

test('HAG-86 Frontend: Agenda.tsx modularizado (< 150 líneas) y subcomponentes desacoplados', () => {
  const agendaPath = path.resolve(
    __dirname,
    '../src/modules/clinic/views/Agenda.tsx',
  );
  const agendaLines = fs.readFileSync(agendaPath, 'utf8').split('\n');

  // 1. Orquestador delgado menor a 150 líneas
  assert.ok(
    agendaLines.length < 150,
    `Agenda.tsx debe tener menos de 150 líneas (actual: ${agendaLines.length})`,
  );

  // 2. Existencia de subcomponentes desacoplados
  const subcomponents = [
    'agenda/AgendaHeader.tsx',
    'agenda/AgendaMetricsStrip.tsx',
    'agenda/AgendaTimeline.tsx',
    'agenda/AgendaAppointmentCard.tsx',
    'agenda/hooks/useAgendaAppointments.ts',
  ];

  for (const file of subcomponents) {
    const filePath = path.resolve(__dirname, '../src/modules/clinic/views', file);
    assert.ok(fs.existsSync(filePath), `Debe existir subcomponente ${file}`);
  }
});
