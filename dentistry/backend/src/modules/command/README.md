# Paleta de comandos (HAG-148, HAG-152)

`POST /commands/interpret` convierte lo que el usuario escribe o dicta en la
paleta (Ctrl+K) en `{ intent, slots, summary }`. **No guarda nada**: el frontend
resuelve al paciente (`GET /patients/resolve`) y abre la pantalla con los datos
precargados para que el usuario confirme.

## Flujo

1. Body `{ text }` (se recorta; 1..300 caracteres, si no 400). Requiere token de
   Dentistry y el módulo de plan `commands` (ver «Extra de pago»); no hay permiso propio.
2. Acciones permitidas (`domain/command-catalog.ts`) según permisos del token y
   módulos del plan vigente:

   | intent | permiso | módulo |
   | --- | --- | --- |
   | `appointment.create` | `dentistry:appointments:create` | `appointments` |
   | `patient.account` | `dentistry:payments:read` | `payments` |
   | `patient.create` | `dentistry:patients:create` | `patients` |
   | `patient.open` | `dentistry:patients:read` (GET /patients/:id) | `patients` |
   | `patient.encounters` | `dentistry:encounters:read` (GET …/clinical-encounters) | `patients` |
   | `patient.health-profile` | `dentistry:encounters:read` (GET …/health-profile) | `patients` |
   | `agenda.show` | `dentistry:appointments:read` (GET /appointments) | `appointments` |
   | `encounter.create` | `dentistry:encounters:create` (POST …/clinical-encounters) | `patients` |
   | `payment.register` | `dentistry:payments:create` (POST …/payment(s)) | `payments` |

   Son los mismos requisitos que los endpoints que sirven cada pantalla (el
   historial clínico pertenece al módulo `patients`). Sin ninguna: 403
   `COMMANDS_NOT_ALLOWED` sin llamar a Core.
3. **Filtro previo** (`application/command-prefilter.ts`): el texto se normaliza
   (minúsculas, sin tildes ni signos) y debe contener alguna raíz (`triggers`)
   de una acción permitida; las raíces coinciden al inicio de palabra. Si no,
   200 `{ intent: 'unknown', slots: {}, summary }` sin llamar a Core y un log
   `command.prefiltered` sin el texto. Es permisivo: solo descarta charla
   evidente ("hola", "gracias", "¿qué hora es?").
4. Se construyen el JSON Schema (solo acciones permitidas + `unknown`) y las
   instrucciones en español con la fecha de hoy en la zona de la sucursal
   activa (la primera de `branchIds`, o la de la organización). El texto del
   usuario viaja solo como mensaje del usuario.
5. `CoreAiClient` llama a Core `POST /internal/ai/extract` (feature
   `dentistry.command-palette`, cabecera `x-internal-service-secret`, timeout 10 s).
6. Post-proceso determinista (`application/command-normalization.ts`): acción no
   permitida → `unknown`; CI solo letras/dígitos y `^\d{5,10}[A-Z0-9]{0,3}$`;
   `date` válida y no pasada (en `agenda.show`, dentro de ±1 año);
   `amount` (Bs) → `amountMinor` entero en centavos, 1..100 000 000; `method` →
   `CASH | TRANSFER | QR | CARD` (enum de pagos) o null; `time` HH:mm; `durationMinutes` 5..480; `birthDate`
   no futura; teléfono 7..15 dígitos; email básico; textos recortados (100/200).
   Se devuelven exactamente los slots de la acción elegida (null si faltan).
7. `summary` lo construye el código: `Entendí: Crear cita · Ernesto · CI 9167738 · sáb 12 dic`,
   `Entendí: Registrar pago · Armando · Bs 200,00 · efectivo`.

## Slots de respuesta por acción

| intent | slots |
| --- | --- |
| `patient.open`, `patient.encounters`, `patient.health-profile`, `encounter.create` | `patientName`, `documentNumber` |
| `agenda.show` | `date` (YYYY-MM-DD), `practitionerName` |
| `payment.register` | `patientName`, `documentNumber`, `amountMinor` (entero), `method` |

Todos pueden ser null.

## Servicios y cotizaciones (IA-04)

El módulo `services` y el permiso `dentistry:services:read` son comunes a las siete acciones. El catálogo de comandos usa también los siguientes requisitos.

| Acción | Datos | Permisos adicionales de Dentistry |
| --- | --- | --- |
| `service.find` | `serviceName` | Ninguno |
| `service.create` | `serviceName`, `priceMinor` | `services:create` |
| `service.edit` | `serviceName`, `priceMinor` | `services:update` |
| `quotation.prepare` | `patientName`, `documentNumber`, `items` | `quotations:read`, `quotations:create` |
| `quotation.find`, `quotation.pdf` | `patientName`, `quoteNumber` | `quotations:read` |
| `quotation.convert` | `patientName`, `quoteNumber` | `quotations:read`, `quotations:convert`, `patients:read`, `treatments:create` y módulos `patients` y `treatments` |

El modelo indica el precio del catálogo en bolivianos mediante `price`. El servidor lo convierte a unidades menores para el formulario. La cotización admite hasta 30 conceptos dictados con `name` y `quantity` entre 1 y 9999. Si una fila es inválida se descarta la interpretación completa. El cliente resuelve cada concepto contra el catálogo activo, obtiene allí precios y moneda y permite revisar o elegir coincidencias. Buscar y asignar un paciente requiere el módulo `patients` y `dentistry:patients:read`. El intérprete nunca guarda, emite ni convierte cotizaciones.

## Tratamientos y odontograma (IA-05)

Las diez acciones requieren el módulo `patients` y el permiso `dentistry:patients:read` para resolver el paciente. Los permisos de la tabla llevan el prefijo `dentistry:`.

| Acción | Módulo y permisos adicionales | Comportamiento |
| --- | --- | --- |
| `treatment.list`, `treatment.budget` | `treatments`, `treatments:read` | Lista y presupuesto acordado, con filtro opcional por nombre |
| `treatment.progress`, `treatment.pending` | `treatments`, `treatments:read` | Pasos reales por tratamiento, excluyendo cancelados |
| `treatment.balance` | `treatments`, `payments`, `treatments:read` y `payments:read` | Saldo devuelto por el servidor |
| `treatment.create` | `treatments`, `treatments:create` | Precarga nombre y presupuesto opcional en Bs para revisar y confirmar |
| `odontogram.open`, `odontogram.tooth`, `odontogram.history` | `encounters:read` | Consulta del odontograma y sus revisiones |
| `odontogram.finding` | `odontogram`, `encounters:read` y `encounters:update` | Selección de pieza para registrar manualmente un hallazgo |

El modelo puede devolver `treatmentName`, `amount` para el alta (convertido a `amountMinor`) y `toothNumber` en nomenclatura FDI. El asistente nunca completa la superficie, el diagnóstico, la fecha o la evolución del odontograma. La consulta de una pieza y el registro de un hallazgo requieren una pieza explícita.

## Agenda avanzada (IA-06)

- `agenda.availability`, `agenda.next` y `agenda.summary` consultan la sucursal activa y la membresía actual o un profesional identificado sin ambigüedad. Admiten `date` y `practitionerName`.
- La disponibilidad estima intervalos en la cuadrícula del usuario, con duración mínima opcional en `durationMinutes`. GET de citas con `overlaps=1` y ambos extremos incluye citas iniciadas antes del rango. Solo las canceladas liberan tiempo. No se reserva un turno.
- `appointment.find`, `appointment.reschedule` y `appointment.cancel` resuelven al paciente antes de listar las citas. Sin día explícito se buscan las próximas. `date` y `time` filtran la cita original. `targetDate` y `targetTime` precargan el nuevo inicio conservando la duración.
- Las escrituras requieren selección, verificación del detalle y confirmación manual. Para cancelar se exige motivo. Se reutilizan los permisos y endpoints de la agenda.

## Errores

| Situación | HTTP | code |
| --- | --- | --- |
| Texto vacío o > 300 | 400 | — (ValidationPipe) |
| El plan no incluye `commands` o no hay plan vigente | 403 | `MODULE_NOT_IN_PLAN` (`module: 'commands'`) |
| Ninguna acción permitida | 403 | `COMMANDS_NOT_ALLOWED` |
| Core 429 | 429 | `COMMAND_RATE_LIMITED` |
| Core 503 `AI_PROVIDER_UNAVAILABLE` (proveedores de IA saturados, HAG-158) | 503 | `COMMANDS_BUSY` |
| Core 503 (otro código) o sin configuración | 503 | `COMMANDS_UNAVAILABLE` |
| Cualquier otro fallo (red, timeout, 4xx/5xx, salida inválida) | 502 | `COMMAND_INTERPRETATION_FAILED` |

Los logs solo registran el estado HTTP y el código de Core; nunca el texto.

## Configuración

`CORE_INTERNAL_URL` y `CORE_INTERNAL_SERVICE_SECRET` (ver `.env.example`).
Opcionales; en producción, con URL definida, https y secreto ≥ 32 caracteres.

## Extra de pago: «Comandos de voz e IA» (HAG-155)

La paleta se vende aparte («Plan + IA»). La habilita la función del plan
`voiceCommands` (`entitlements.features.voiceCommands === true`), que Dentistry
traduce al módulo `commands` (`MODULE_FEATURES` en
`auth/application/contracts/plan-entitlements.ts`).

- `POST /commands/interpret` lleva `@RequireModule('commands')`
  (`DentistryJwtGuard` → `DentistryModuleGuard`): sin el módulo responde 403
  `MODULE_NOT_IN_PLAN` antes de calcular acciones y sin llamar a Core.
  `GET /patients/resolve` no cambia: es una lectura de pacientes (módulo `patients`).
- **Excepción a los snapshots antiguos**: un snapshot sin `features`
  (`modules: null`) habilita todos los módulos salvo los de `EXPLICIT_ONLY_MODULES`
  (incluidos `commands` y `googleCalendar`). `/auth/me` sigue enviando `modules: null` y el frontend
  aplica la misma regla (`shared/plan/plan-access.ts`).
- Frontend: sin el módulo no se muestra el botón de la barra superior, Ctrl+K /
  Cmd+K no se intercepta y la paleta no se monta. Si la sesión está desactualizada
  y el backend responde `MODULE_NOT_IN_PLAN`, la paleta muestra el mensaje común
  de módulo no incluido en el plan.

### Cómo habilitarlo (Core, sin SQL)

1. Core → «Planes de Suscripcion» (`/plans`) → «Crear plan» (o «Editar» uno existente) y marcar
   **Comandos de voz e IA** en las funciones, junto con las demás que incluya.
2. En la misma pantalla, «Asignar plan» a la organización (o «Reemplazar» en su
   asignación de Dentistry) con ese plan.

Para quitarlo: desmarcar la función en el plan y volver a asignarlo/reemplazarlo,
o asignar un plan que no la tenga.

**La asignación copia las funciones del plan**: `assign` en Core
(`prisma-plan.repository.ts`) guarda `entitlementsSnapshot` con una copia de
`plan.entitlements` en ese momento, y editar un plan (`update`) solo cambia el
catálogo. Por eso **editar un plan ya asignado no afecta a las organizaciones que
lo tienen**: hay que «Reemplazar» su asignación (aunque sea con el mismo plan) para
que tomen el snapshot nuevo. Ojo: reemplazar recalcula la vigencia desde el
«Inicio de vigencia» elegido y reinicia el contador de renovaciones. Cambiar el
estado (Activar/Suspender/Cancelar) no vuelve a copiar el plan.

Una vez reasignado, el backend lo aplica en la siguiente petición (lee la
asignación vigente en cada llamada); el frontend lo refleja al volver a cargar la
página (`/auth/me` se pide con `cache: "no-store"` al renderizar el layout).
