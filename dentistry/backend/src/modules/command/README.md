# Paleta de comandos (HAG-148)

`POST /commands/interpret` convierte lo que el usuario escribe o dicta en la
paleta (Ctrl+K) en `{ intent, slots, summary }`. **No guarda nada**: el frontend
resuelve al paciente (`GET /patients/resolve`) y abre la pantalla con los datos
precargados para que el usuario confirme.

## Flujo

1. Body `{ text }` (se recorta; 1..300 caracteres, si no 400). Requiere token de
   Dentistry; no hay permiso propio.
2. Acciones permitidas (`domain/command-catalog.ts`) según permisos del token y
   módulos del plan vigente:

   | intent | permiso | módulo |
   | --- | --- | --- |
   | `appointment.create` | `dentistry:appointments:create` | `appointments` |
   | `patient.account` | `dentistry:payments:read` | `payments` |
   | `patient.create` | `dentistry:patients:create` | `patients` |

   Sin ninguna: 403 `COMMANDS_NOT_ALLOWED` sin llamar a Core.
3. Se construyen el JSON Schema (solo acciones permitidas + `unknown`) y las
   instrucciones en español con la fecha de hoy en la zona de la sucursal
   activa (la primera de `branchIds`, o la de la organización). El texto del
   usuario viaja solo como mensaje del usuario.
4. `CoreAiClient` llama a Core `POST /internal/ai/extract` (feature
   `dentistry.command-palette`, cabecera `x-internal-service-secret`, timeout 10 s).
5. Post-proceso determinista (`application/command-normalization.ts`): acción no
   permitida → `unknown`; CI solo letras/dígitos y `^\d{5,10}[A-Z0-9]{0,3}$`;
   `date` válida y no pasada; `time` HH:mm; `durationMinutes` 5..480; `birthDate`
   no futura; teléfono 7..15 dígitos; email básico; textos recortados (100/200).
   Se devuelven exactamente los slots de la acción elegida (null si faltan).
6. `summary` lo construye el código: `Entendí: Crear cita · Ernesto · CI 9167738 · sáb 12 dic`.

## Errores

| Situación | HTTP | code |
| --- | --- | --- |
| Texto vacío o > 300 | 400 | — (ValidationPipe) |
| Ninguna acción permitida | 403 | `COMMANDS_NOT_ALLOWED` |
| Core 429 | 429 | `COMMAND_RATE_LIMITED` |
| Core 503 o sin configuración | 503 | `COMMANDS_UNAVAILABLE` |
| Cualquier otro fallo (red, timeout, 4xx/5xx, salida inválida) | 502 | `COMMAND_INTERPRETATION_FAILED` |

Los logs solo registran el estado HTTP y el código de Core; nunca el texto.

## Configuración

`CORE_INTERNAL_URL` y `CORE_INTERNAL_SERVICE_SECRET` (ver `.env.example`).
Opcionales; en producción, con URL definida, https y secreto ≥ 32 caracteres.
