# API de pacientes

Todas las operaciones requieren un token Bearer emitido por Core para la audiencia
`dentistry-api`. `DentistryJwtGuard` verifica firma, emisor, audiencia, vigencia y
claims. `DentistryPermissionGuard` comprueba el permiso exacto de la operación.

| Operación | Permiso del token |
| --- | --- |
| `GET /patients` | `dentistry:patients:read` |
| `GET /patients/quota` | `dentistry:patients:read` |
| `GET /patients/resolve` | `dentistry:patients:read` |
| `GET /patients/:id` | `dentistry:patients:read` |
| `POST /patients` | `dentistry:patients:create` |
| `PATCH /patients/:id` | `dentistry:patients:update` |
| `DELETE /patients/:id` | `dentistry:patients:delete` |

Estos códigos deben existir y estar asignados a los roles en Core para que se
incluyan en los tokens. Esta conexión no crea permisos ni modifica roles.

La organización se obtiene de `principal.organizationId`. La autoría usa
`principal.membershipId`: `createdByMembershipId` en altas y
`updatedByMembershipId` en ediciones y eliminación lógica. `sub` identifica al usuario global y no
se utiliza como membresía.

Los DTO HTTP no aceptan esos campos de contexto. La configuración actual de
`ValidationPipe` elimina los campos desconocidos del body y de los DTO de query;
si un cliente antiguo los envía, no sustituyen los valores del token.

El listado acepta `search`, `status`, `page`, `pageSize` y `createdFrom` /
`createdTo` (fechas civiles `YYYY-MM-DD`, inclusivas, interpretadas en la zona
horaria de la organización), y devuelve `{ items, pagination }`. Alta y edición
aceptan además `maritalStatus`, `occupation` y `origin` (texto opcional). Los identificadores de ruta deben ser UUID válidos.
Los datos y el conteo se restringen a la organización autenticada. La lectura
o edición de un id ajeno devuelve 404.

DELETE no elimina físicamente el registro: guarda la fecha y hora actuales en
`deletedAt` y la membresía que hizo el cambio en `updatedByMembershipId`. Los
pacientes eliminados dejan de aparecer en el listado y no pueden consultarse,
editarse ni eliminarse de nuevo; sus datos relacionados se conservan.

Un token ausente o inválido devuelve 401; un token válido sin el permiso
requerido devuelve 403. Los cambios de permisos se reflejan al emitir un nuevo
token; se conserva la política actual de vigencia de Dentistry.

La asignación clínica por odontólogo sigue siendo una regla adicional pendiente.

## Resolución de pacientes (`GET /patients/resolve`)

Pensada para la paleta de comandos: identifica a un paciente a partir de lo que
el usuario escribió o dictó. No sustituye al listado ni cambia su búsqueda.

- Query: `name?` (≤100) y `documentNumber?` (≤20). Hace falta al menos un criterio
  utilizable; si no, 400 `RESOLVE_CRITERIA_REQUIRED`.
- `name` se divide en palabras de 2 o más caracteres (hasta 4) y **todas** deben
  aparecer en `firstName` o `lastName`, sin distinguir mayúsculas ni tildes
  (`translate()` en SQL parametrizado; no depende de la extensión `unaccent`).
- `documentNumber` se compara exacto usando solo letras y dígitos, en mayúsculas
  (`"91 67.738-lp"` equivale a `9167738LP`). Con ambos criterios deben cumplirse los dos.
- Solo pacientes `ACTIVE` y no eliminados de la organización del token, ordenados
  por apellido y nombre.
- Respuesta: `{ candidates: [{ id, firstName, lastName, documentNumberMasked,
  birthDate, phoneMasked }], hasMore }`, con hasta 5 candidatos. Documento y
  teléfono solo muestran los 3 últimos caracteres (`****738`); nunca completos.

## Plan de la organización

- Todo el controlador exige la función `clinicalHistory` del plan (`@RequireModule('patients')`); sin ella responde 403 `MODULE_NOT_IN_PLAN`.
- `GET /patients/quota` devuelve `{ used, limit }`: pacientes no eliminados y `limits.patients` del plan (`null` si el plan no lo define).
- El alta y la conversión de persona a paciente comprueban el cupo dentro de la transacción, bajo un bloqueo por organización (`patient-quota.ts`). Al alcanzarlo responden 403 `{ code: 'PLAN_LIMIT_REACHED', resource: 'patients', limit, message }`.
- Inactivar un paciente no libera cupo; eliminarlo sí.
