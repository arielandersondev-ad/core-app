# Plan de datos y permisos para la demo (HAG-98)

> Estado: plan, sin ejecutar. Nada de lo que sigue se aplica con SQL ni con `db:update`. Todos los pasos se hacen desde Core (UI o API) con un usuario administrador.

> **Actualización de Servicios y cotizaciones (COT-01).** Las indicaciones históricas de HAG-95 para retirar todos los permisos de servicios aplican a la demo anterior. Para habilitar el catálogo, activar la función `services` en el plan efectivo y asignar `dentistry:services:read`. El alta y la edición requieren `dentistry:services:create` y `dentistry:services:update`, respectivamente. La desactivación usa el permiso de edición.
>
> El historial requiere además `dentistry:quotations:read`. Asignar según el rol `dentistry:quotations:create` para crear y duplicar, `dentistry:quotations:update` para editar borradores y emitir, `dentistry:quotations:override-price` para personalizar precios y `dentistry:quotations:cancel` para rechazar o anular. Para elegir paciente se necesita el módulo patients y `dentistry:patients:read`. Para convertir se requieren también el módulo treatments, `dentistry:quotations:convert` y `dentistry:treatments:create`. El permiso `dentistry:treatments:read` habilita la consulta del tratamiento en la cuenta. Renovar la sesión tras los cambios en Core.

## 1. Objetivo

Dejar una organización de Dentistry lista para la demo, con estos datos:

- Los permisos `dentistry:*` que exigen los controladores existen en `core.Permission`.
- Los roles de la organización tienen esos permisos.
- La organización tiene asignado el plan estándar con las funciones correctas.

Hoy ningún seed del repo crea permisos `dentistry:*`. Las personas de desarrollo (`dentistry/frontend/src/features/dev-auth/types/personas.ts`) los traen escritos a mano, pero un usuario real que entra por `/login` recibe solo los permisos que tengan sus roles en la BD.

## 2. Cómo funcionan hoy los permisos y el plan

- **Permisos en el token.** Core lee los permisos de los roles de la membresía y firma el JWT de Dentistry solo con los que empiezan por `dentistry:` (`core/backend/src/modules/auth/application/services/audience-permission-filter.ts`). `DentistryPermissionGuard` compara el permiso requerido con el claim `permissions` y no consulta la BD.
  - Consecuencia: un cambio de permisos llega al usuario cuando vuelve a iniciar sesión o cuando se renueva el token. `refresh-session.use-case.ts` vuelve a leer el registro del usuario.
- **Plan.** `PUT /organizations/:id/plans/DENTISTRY` copia `Plan.entitlements` en `OrganizationPlanAssignment.entitlementsSnapshot` (`prisma-plan.repository.ts`, `assign`). Dentistry lee **solo esa copia** (`prisma-plan-entitlements.reader.ts`).
  - Editar el plan del catálogo no afecta a las organizaciones que ya lo tienen. Hay que **reasignarlo**.
- **Funciones → módulos** (`dentistry/backend/src/modules/auth/application/contracts/plan-entitlements.ts`):

  | Función (`entitlements.features`) | Módulos que habilita |
  |---|---|
  | `clinicalHistory` | `patients` (incluye historial) |
  | `appointments` | `agenda`, `appointments` |
  | `procedureNotes` | `procedures` |
  | `dashboard` | `dashboard` |
  | `treatments` | `treatments` |
  | `payments` | `payments` |
  | `files` | `files` (exige `limits.fileStorageBytes` y `limits.filesPerPatient`) |
  | `services`, `inventory` | Sin uso tras HAG-95 y HAG-96; dejarlos en `false` |

## 3. Inventario de permisos

Fuente: `@RequirePermission` en `dentistry/backend/src`. La columna "En seed" se refiere a cualquier seed o fixture versionado que cree la fila en `core.Permission`. **No hay ninguno**: solo aparecen en tests con JWT firmados a mano y en las personas de desarrollo.

| Permiso | Usado por | En seed | Estado tras esta sesión |
|---|---|---|---|
| `dentistry:appointments:read` | `GET /appointments`, `GET /appointments/:id`, `GET /persons`, `GET /persons/:id` | No | En uso; también lo usará `GET` de profesionales (HAG-93) |
| `dentistry:appointments:create` | `POST /appointments`, `POST /persons` | No | En uso |
| `dentistry:appointments:update` | `PATCH /appointments/:id/status` | No | En uso |
| `dentistry:appointments:cancel` | `POST /appointments/:id/cancel` | No | En uso |
| `dentistry:patients:read` | `GET /patients`, `/patients/quota`, `/patients/:id` | No | En uso |
| `dentistry:patients:create` | `POST /patients`, `POST /persons/:id/convert` | No | En uso |
| `dentistry:patients:update` | `PATCH /patients/:id` | No | En uso |
| `dentistry:patients:delete` | `DELETE /patients/:id` | No | En uso |
| `dentistry:encounters:read` | Listado, detalle y datos de referencia de atenciones; `GET health-profile` | No | En uso |
| `dentistry:encounters:create` | `POST .../clinical-encounters`, `POST .../quick` | No | En uso |
| `dentistry:encounters:update` | Procedimientos, completar; `PATCH health-profile` | No | En uso |
| `dentistry:encounters:void` | `POST .../:encounterId/void` | No | En uso |
| `dentistry:files:read` | Listado, URL de acceso, `GET /clinical-files/quota` | No | En uso |
| `dentistry:files:create` | `POST .../uploads`, `POST .../:fileId/complete` | No | En uso |
| `dentistry:files:update` | `PATCH .../:fileId` | No | En uso |
| `dentistry:files:delete` | `DELETE .../:fileId` | No | En uso |
| `dentistry:treatments:read` | `GET .../treatments`, detalle | No | En uso |
| `dentistry:treatments:create` | `POST .../treatments` | No | En uso |
| `dentistry:treatments:update` | `PATCH .../treatments/:id` | No | En uso |
| `dentistry:payments:read` | Pagos, cuenta del tratamiento, pago y propuesta de la atención | No | En uso |
| `dentistry:payments:create` | Abono al tratamiento, pago de la atención | No | En uso |
| `dentistry:payments:void` | `POST .../payments/:id/void` | No | En uso |
| `dentistry:branches:switch` | `GET /branches` (Dentistry) y `POST /auth/dentistry/switch-branch` (Core) | No | **Nuevo (HAG-103).** "Mi clínica" y cambio de sucursal |
| `dentistry:services:read` / `create` / `update` / `delete` | `/services` | No | **Sin uso tras HAG-95.** No crearlos; si ya existen, quitarlos de los roles |
| `dentistry:services:manage` | Ningún controlador (solo personas de desarrollo y frontend) | No | Obsoleto; no crear |

En total hay que crear **23 permisos**, todos en uso (22 de los módulos más `dentistry:branches:switch`, HAG-103).

Además, un permiso **de Core** para el propietario (HAG-106):

| Permiso | Usado por | Estado |
|---|---|---|
| `users:roles:assign:organization` | `GET` y `PUT /organizations/:organizationId/users/:userId/roles` (Core) | **Nuevo (HAG-106).** Cambiar los roles de los usuarios de su propia organización. No viaja al token de Dentistry (no empieza por `dentistry:`) |

Los usuarios de Core no lo necesitan: para ellos el mismo endpoint exige `users:update` en la organización administradora.

## 4. Matriz rol → permisos recomendada

El modelo de Core no fija roles: cada organización los crea en el setup (`POST /organizations/setup`, lista `roles`) o desde `/roles`. Se proponen tres roles, alineados con las personas de desarrollo:

| Permiso | Propietario (`OWNER`) | Odontólogo (`DENTIST`) | Recepción (`RECEPTION`) |
|---|:-:|:-:|:-:|
| `appointments:read` / `create` / `update` | ✅ | ✅ | ✅ |
| `appointments:cancel` | ✅ | — | ✅ |
| `patients:read` | ✅ | ✅ | ✅ |
| `patients:create` / `update` | ✅ | — | ✅ |
| `patients:delete` | ✅ | — | — |
| `encounters:read` / `create` / `update` | ✅ | ✅ | — |
| `encounters:void` | ✅ | — | — |
| `files:read` / `create` / `update` | ✅ | ✅ | — |
| `files:delete` | ✅ | — | — |
| `treatments:read` | ✅ | ✅ | ✅ |
| `treatments:create` / `update` | ✅ | ✅ | — |
| `payments:read` / `create` | ✅ | ✅ | ✅ |
| `payments:void` | ✅ | — | — |
| `branches:switch` | ✅ | — | — |
| `users:roles:assign:organization` (Core) | ✅ | — | — |

Justificación:

- **Las operaciones destructivas** (`delete`, `void`) quedan solo en el propietario: anular un pago o una atención deja auditoría y afecta al saldo.
- **Cobros (decisión confirmada, HAG-99):** todos los roles pueden cobrar (`payments:read|create`), pero cada pago registra siempre quién lo hizo. `receivedByMembershipId` sale del token, nunca del cuerpo de la petición, y la cuenta del paciente y el panel de cobro de la atención muestran "Registrado por <nombre>". Las anulaciones muestran "Anulado por <nombre>", con fecha y motivo.
- **El odontólogo** registra la parte clínica (atenciones, archivos, presupuesto del tratamiento) y puede cobrar, pero no da de alta pacientes.
- **Recepción** agenda, da de alta pacientes y cobra abonos, pero no ve el historial clínico. Ve el tratamiento (`treatments:read`) porque la cuenta del paciente muestra presupuesto y saldo.
  - Ojo: la propuesta de cobro de la atención (`GET .../payment-proposal`) solo exige `payments:read`. La pantalla de la atención, en cambio, exige `encounters:read`, así que recepción cobra desde `/patients/:id/account`.
- `docs/plan-starter/README.md` §8 decía que los permisos de cobros iban "solo al propietario". El usuario decidió que los cobros los pueden hacer todos, registrando quién fue. La anulación (`payments:void`) sigue siendo solo del propietario, porque revierte dinero y reabre el saldo.

### Reglas confirmadas

- **Cobros:** cualquier rol puede registrar un pago. El autor queda registrado y visible (ver arriba).
- **Una sucursal a la vez (HAG-103):** el token de Dentistry lleva una sola sucursal activa (`branchIds` con un elemento); toda la API filtra por ella. Sin cambios de BD: la membresía puede seguir teniendo varias sucursales asignadas en Core.
  - **Primera sucursal:** la asignación vigente más antigua de la membresía (`OrganizationMembershipBranch.createdAt`, y el `id` en caso de empate) cuya sucursal está activa y es de la organización. Es la que recibe quien no puede cambiar de sucursal.
  - **Cambiar de sucursal:** solo con `dentistry:branches:switch` (propietario), desde la pestaña **Mi clínica** (`/my-clinic`). Core valida asignación, estado y permiso (`POST /auth/dentistry/switch-branch`); si lo rechaza responde 403 `BRANCH_NOT_ASSIGNED` o `BRANCH_SWITCH_FORBIDDEN` y la sesión no cambia.
  - **Al iniciar sesión:** quien tiene el permiso entra a la última sucursal usada en ese navegador (cookie HttpOnly `crowant_dentistry_branch`, que guarda `<userId>.<branchId>`); si ya no es válida o la dejó otro usuario, a la primera. En un navegador compartido nadie hereda la sucursal anterior. No hay pantalla de selección obligatoria.
- **Cambiar los roles de un usuario existente (HAG-106):** pueden hacerlo el propietario y cualquier usuario de Core.
  - **Propietario:** quien tiene `users:roles:assign:organization`. Solo en su organización y solo con roles propios de ella; no concede roles globales (`Role.organizationId` NULL) ni retira los que Core asignó. No aplica a la organización administradora, cuyos roles dan acceso a la plataforma.
  - **Core:** miembro de la organización administradora con `users:update`, sobre cualquier organización y también con roles globales.
  - La organización nunca se queda sin propietario: el cambio que deje a cero las membresías activas con `users:roles:assign:organization` (en la administradora, con `users:update`) se rechaza con 409 `LAST_ORGANIZATION_OWNER`, también si es el propio propietario quien se lo quita.
  - Cada cambio queda auditado como `MEMBERSHIP_ROLES_REPLACED` con los roles antes y después. Core relee los permisos en cada petición; Dentistry los recibe al renovar la sesión (≤ vida del access token) o al volver a iniciar sesión.
- **Asignación de citas (HAG-93):** una cita puede asignarse a cualquier profesional de la sucursal de la cita, no solo a uno mismo. Profesional es quien tiene `dentistry:encounters:create`, es decir, el propietario y el odontólogo; recepción no. Si se elige alguien fuera de esa lista, el backend responde 400 `PRACTITIONER_NOT_AVAILABLE`.

## 5. Plan de la organización

Se usa el plan estándar de la vertical `DENTISTRY`, editado desde `/plans` en Core (formulario con las funciones de `core/frontend/src/features/plan/data/plan-features.ts`).

```json
{
  "schemaVersion": 1,
  "features": {
    "clinicalHistory": true,
    "appointments": true,
    "procedureNotes": true,
    "dashboard": true,
    "treatments": true,
    "payments": true,
    "files": true,
    "services": false,
    "inventory": false,
    "odontogram": false,
    "customForms": false,
    "patientSelfService": false
  },
  "limits": {
    "patients": 300,
    "members": 3,
    "branches": 2,
    "fileStorageBytes": "<valor vigente del plan, no cambiar>",
    "filesPerPatient": "<valor vigente del plan, no cambiar>"
  }
}
```

- `treatments: true` es el cambio que falta (`docs/plan-cobros-ortodoncia.md` §3).
- `services` e `inventory` quedan en `false`: sus pantallas se retiran (HAG-95, HAG-96). Si quedaran en `true`, `plan.modules` anunciaría módulos que no existen.
- `limits.members` y `limits.branches` deben cubrir lo que tendrá la demo: propietario, odontólogo y recepción son 3 miembros, y la organización de desarrollo tiene 2 sucursales. Los cupos se comprueban al crear usuarios y sucursales en Core (`organization-plan-quota.ts`). Si el plan real del cliente tiene un límite menor, la demo se ajusta al plan, no al revés.
- **Reasignar** después de editar: `PUT /organizations/:id/plans/DENTISTRY` con el mismo `planId`. Esto reescribe `entitlementsSnapshot` y **también reinicia** `startsAt`, `endsAt`, `renewalCount` y `renewalPreference`. En la demo es aceptable. En una organización con vigencia real, revisar antes las fechas.

## 6. Procedimiento paso a paso (solo Core)

Requisito: un usuario de Core con `roles:read|create|update`, `plans:read|update|assign`, `users:read|create` y `organizations:read`, sobre la organización de la demo.

| # | Paso | Dónde | Verificación |
|---|---|---|---|
| 1 | Inventario: listar los permisos existentes | `/roles` → editor de permisos (`GET /role/permissions`) | Anotar cuáles de los 23 ya existen. Si hay algún `dentistry:services:*`, anotarlo para el paso 3 |
| 2 | Crear los permisos que falten, con código exacto (`dentistry:<recurso>:<acción>`) y nombre legible | `/roles` → "Crear permiso" (`POST /role/permissions`) | La lista agrupada por recurso muestra `appointments`, `patients`, `encounters`, `files`, `treatments` y `payments` con todas sus acciones. El código se normaliza a minúsculas; un 409 o duplicado indica que ya existía |
| 3 | Crear los roles que falten en la organización (`OWNER`, `DENTIST`, `RECEPTION`) | `/roles` → "Crear rol" (`POST /role/create` con `organizationId`) | `GET /role/get-list-org?organizationId=…` los muestra |
| 4 | Asignar permisos a cada rol según §4 | `/roles` → seleccionar rol → editor → guardar (`PUT /role/:roleId/permissions`) | **El PUT reemplaza la lista completa**: incluir también los permisos de Core que el rol ya tenía. `GET /role/permissions/:roleId` devuelve exactamente la lista esperada, sin `dentistry:services:*` |
| 5 | Editar el plan estándar: `treatments: true`, `services` e `inventory` en `false`, límites según §5 | `/plans` → editar (`PATCH /plans/:id`) | `GET /plans/:id` refleja las funciones. El backend rechaza `files: true` sin cupos de archivos |
| 6 | Reasignar el plan a la organización | `/plans` → "Asignar" (`PUT /organizations/:id/plans/DENTISTRY`, estado `ACTIVE`) | `GET /organizations/:id/plans` muestra la asignación `ACTIVE`. En `audit` aparece `ORGANIZATION_PLAN_REPLACED` |
| 7 | Usuarios de la demo con su rol y sucursales | `/users/create` (`POST /users/create` con `roleIds` y `branchIds`) | `GET /users` muestra cada usuario con su rol y sus sucursales. Las sucursales solo se asignan al crear el usuario (hueco H1) |
| 7b | Corregir los roles de un usuario ya creado | `/users/:id` → "Roles del usuario" (`PUT /organizations/:organizationId/users/:userId/roles` con `roleIds`) | La pantalla muestra los roles guardados de cada organización. Un 409 `LAST_ORGANIZATION_OWNER` indica que se iba a quitar el último propietario. En `audit` aparece `MEMBERSHIP_ROLES_REPLACED` |
| 8 | Cerrar sesión e iniciar de nuevo en Dentistry con cada usuario | `/login` de Dentistry | El token anterior conserva los permisos viejos hasta renovarse |

### Verificación en Dentistry

Para cada usuario de la demo:

1. `GET /auth/me` (o la tarjeta de sesión del frontend) devuelve:
   - `permissions` igual a la columna del rol en §4.
   - `plan.modules` igual a `["patients","agenda","appointments","procedures","dashboard","treatments","payments","files"]`.
   - `plan.limits` con los cupos de §5.
2. Recorrido por pantalla:
   - **Propietario:** "Mi clínica" lista sus sucursales con la activa marcada; cambiar a otra actualiza la sucursal de la barra superior y la agenda, y tras cerrar sesión y volver a entrar sigue en la última elegida. Además: dashboard, agenda (crear cita con el profesional real, HAG-93), paciente nuevo, ficha de salud, atención completa con procedimientos y precio, cobro de la atención, cuenta del paciente con presupuesto y abono, subir y anular archivo, anular pago.
   - **Odontólogo:** agenda, atención y cobro de la atención; el pago muestra "Registrado por" con su nombre. Al intentar anular un pago debe recibir 403 sin romper la pantalla.
   - **Recepción:** agenda, alta de paciente y abono desde la cuenta; el abono muestra "Registrado por" con su nombre. Abrir una atención debe dar 403.
   - **Odontólogo y recepción:** no ven "Mi clínica" en el menú; `GET /auth/me` muestra una sola sucursal en `context.branchIds` (la primera asignada) y su nombre en `context.activeBranch`.
3. Ninguna respuesta devuelve `MODULE_NOT_IN_PLAN` en los módulos activos.

## 7. Automatización (ticket futuro)

Repetir estos pasos a mano en cada entorno es frágil. Se propone un **seed idempotente versionado** con estas características:

- **Dónde:** `core/backend/scripts/seed-dentistry-access.mjs` (o un comando de Nest), con el catálogo de permisos y la matriz de §4 en un archivo de datos del repo, por ejemplo `core/backend/src/modules/role/data/dentistry-permission-catalog.ts`. El mismo catálogo puede alimentar un test que compare con los `@RequirePermission` de Dentistry y falle si aparece un permiso nuevo sin catalogar.
- **Cómo:** usa los casos de uso y repositorios de Core (`CreatePermissionUseCase`, `ReplaceRolePermissionsUseCase`) o su API HTTP con un token de administrador. Así respeta validaciones y auditoría.
  - "Crear si no existe" por `code`. Reemplazar permisos de rol solo con la unión de los actuales y los del catálogo.
  - Modo `--dry-run` que imprime el diff.
- **Por qué no SQL suelto:** `AGENTS.md` prohíbe SQL directo contra Neon y archivos `.sql` sueltos. Además, el SQL saltaría la auditoría (`writeAuditLog`) y las validaciones de formato de código.
  - Tampoco es una migración: los permisos son datos de catálogo de cada entorno, no parte del contrato de `packages/db`.
- **Entornos:** se ejecuta explícitamente por entorno (`dev`, luego QA con autorización). Nunca forma parte de `db:update`.
- **Plan:** el seed no reasigna planes por su cuenta. Como mucho, avisa si el `entitlementsSnapshot` de la organización difiere del plan del catálogo.

## 8. Huecos de Core que afectan a este plan

| # | Hueco | Impacto | Alternativa hoy |
|---|---|---|---|
| H1 | **Roles: resuelto en HAG-106** (`PUT /organizations/:organizationId/users/:userId/roles` y la pantalla "Roles del usuario"). Sigue sin haber endpoint para cambiar las **sucursales** de una membresía existente | Un usuario creado con las sucursales equivocadas no se corrige desde Core | Crear el usuario de nuevo con otro correo |
| H2 | `PUT /role/:roleId/permissions` reemplaza la lista completa; no hay "agregar" | Riesgo de quitar sin querer permisos de Core al rol | Partir siempre de `GET /role/permissions/:roleId` y revisar el editor antes de guardar |
| H3 | No hay endpoint para borrar o desactivar un `Permission` | Los `dentistry:services:*`, si existen, quedan en el catálogo | Quitarlos de todos los roles; no tienen efecto sin controlador |
| H4 | Reasignar el plan reinicia la vigencia (`startsAt`, `endsAt`, `renewalCount`) | En una organización real se pierde el historial de renovación | Aceptable en la demo; pedir un endpoint "refrescar snapshot" que conserve la vigencia |
| H5 | El token no se invalida al cambiar permisos | Hasta el siguiente refresh el usuario conserva los permisos anteriores (≤ vida del access token) | Pedir a los usuarios de la demo que cierren sesión tras el paso 4 |
| H6 | El catálogo de funciones del frontend de Core (`plan-features.ts`) sigue ofreciendo `services` e `inventory` | Un administrador puede activarlos y `plan.modules` anunciaría módulos retirados | Dejarlos en `false`; retirarlos del catálogo en un ticket aparte |
| H7 | El diálogo de asignar plan usa UTC y la zona del navegador para `startsAt` | La asignación puede empezar un día antes o después | Asignar sin fecha (toma "ahora") |

## 9. Checklist de la demo

- [ ] Los 23 permisos de §3 existen en Core (incluido `dentistry:branches:switch`, solo en `OWNER`); no se creó ningún `dentistry:services:*` nuevo.
- [ ] `users:roles:assign:organization` existe en Core y solo lo tiene `OWNER` (HAG-106).
- [ ] `OWNER`, `DENTIST` y `RECEPTION` tienen exactamente los permisos de §4; los tres tienen `payments:read|create`.
- [ ] Cada pago de la demo muestra "Registrado por" con el nombre de quien lo cobró.
- [ ] El plan estándar tiene `treatments: true`, `services` e `inventory` en `false`, y cupos suficientes para usuarios y sucursales.
- [ ] El plan está **reasignado** a la organización y `ACTIVE`.
- [ ] Cada usuario de la demo inició sesión de nuevo y su `GET /auth/me` coincide con lo esperado.
- [ ] El recorrido de §6 pasa con los tres roles, incluidos los 403 esperados.
- [ ] HAG-93 a HAG-96 están desplegados en el entorno de la demo (profesionales reales, sin datos ficticios, sin Servicios ni Inventario).
- [ ] Ningún paso se hizo con SQL ni con `db:update`.

## 10. Riesgos

- **Permiso con un error tipográfico:** el guard compara cadenas exactas y responde 403 sin más detalle. Mitigación: verificar con `GET /auth/me` y no solo en la UI.
- **Olvidar la reasignación:** Dentistry sigue con el snapshot viejo y responde `MODULE_NOT_IN_PLAN` en tratamientos.
- **Cupo de miembros o sucursales insuficiente:** `PLAN_LIMIT_REACHED` al crear usuarios en el paso 7.
- **El PUT de permisos de rol borra permisos de Core:** ver H2.
- **Datos de la demo en una base compartida:** confirmar el entorno antes de empezar. Los cambios en QA requieren autorización.
