# Plan de implementación: cambio seguro de contraseña en Core

> Fecha: 2026-12-05 · Ticket del plan: HAG-97 · Estado: **implementado (2026-12-06) con cambios de alcance** (ver "Estado de la implementación"). Corresponde a la fase F7 de [plan-starter/README.md](plan-starter/README.md).

## Estado de la implementación

Lo implementado difiere del plan original en dónde vive el cambio propio. Las secciones siguientes se conservan como diseño de referencia.

| Ticket | Qué quedó |
|---|---|
| HAG-120 | Política única en `core/backend/src/modules/user/domain/password-policy.ts` (+ `application/password-policy.ts`): mínimo 8 caracteres, máximo 72 bytes UTF-8, una mayúscula, un número, sin el correo (completo o parte local de 3+ caracteres) y, en el cambio propio, distinta de la actual. Error `400 { code: 'PASSWORD_POLICY', rules: [...] }` con reglas `MIN_LENGTH`, `MAX_BYTES`, `UPPERCASE`, `DIGIT`, `CONTAINS_EMAIL`, `SAME_AS_CURRENT`. La creación de usuarios la aplica (el `@MaxLength(72)` contaba caracteres). |
| HAG-121 | **Cambio propio desde Dentistry ("Mi perfil")**, no desde Core: `POST /auth/dentistry/password` sin guard JWT; la sesión se identifica con su `refresh_token` en el cuerpo, como `dentistry/switch-branch`. Cuerpo `{ refresh_token, currentPassword, newPassword, preferredBranchId?, preferredBranchUserId? }`. `200` con el `AuthResult` de una sesión nueva (conserva la última sucursal usada). Errores: `400` DTO o `PASSWORD_POLICY`; `401 INVALID_SESSION` (refresh token mal formado, inexistente, revocado, rotado, vencido, inactivo o anterior a `passwordChangedAt`; no rota ni revoca); `401 INVALID_CURRENT_PASSWORD` (cuenta en el contador del login); `403 VERTICAL_ACCESS_DENIED`; `423 ACCOUNT_LOCKED` (cuenta bloqueada, o este fallo alcanzó el bloqueo: entonces revoca todas las sesiones). Éxito en una transacción: hash, `passwordChangedAt`, desbloqueo, revocación de todas las sesiones, sesión nueva con `createdAt = passwordChangedAt` y auditoría `PASSWORD_CHANGED`. |
| HAG-122 | **Recuperación = restablecer desde Core.** `POST /users/:userId/password-reset` con `JwtAuthGuard` + `CoreAccessGuard` y `@RequireCoreAccess('users:password:reset')`, cuerpo `{ newPassword }`, `204`. Errores: `400 PASSWORD_POLICY` (sin `SAME_AS_CURRENT`), `403 PASSWORD_RESET_SELF`, `403 PASSWORD_RESET_FORBIDDEN` (afectado de la organización administradora y actor sin `roles:update`), `404 USER_NOT_FOUND`. Revoca todas las sesiones del afectado (la del actor no) y audita `PASSWORD_RESET` con el actor en `userId`/`actorMembershipId` y `metadata.targetUserId`. Frontend: `/users/[id]/change-password` es "Restablecer contraseña" (nueva + confirmación + confirmación explícita de cierre de sesiones), por el BFF (`POST ^users/<uuid>/password-reset$`, sin query). La acción solo se muestra con `users:password:reset` (leído de `GET /auth/me` en el servidor). |

**Datos pendientes (desde Core, nunca por SQL):** crear el permiso `users:password:reset` y asignarlo a los roles administradores de la organización administradora.

**Pendiente:**

- Ventana residual de los access tokens de Dentistry (hasta 30 min, sección 4.8 / HAG-97g): siguen valiendo tras el cambio o el restablecimiento hasta que expiran.
- Enlace de recuperación por correo ("Olvidé mi contraseña").
- Cambio de contraseña propio en Core (Ajustes → Seguridad, `POST /auth/password`): hoy Core muestra que no se puede restablecer la propia contraseña desde `/users/[id]`.
- Limitación de frecuencia (`@nestjs/throttler`, HAG-97f): el bloqueo por intentos cubre la fuerza bruta sobre la contraseña actual.

## 1. Problema actual

- `core/frontend/src/features/user/views/change-password-page.tsx` (ruta `/users/[id]/change-password`) valida en el navegador y ejecuta `setSuccess(true)` sin llamar a ninguna API. El usuario ve "contraseña actualizada", pero la contraseña no cambia.
- `change-email-page.tsx` (`/users/[id]/change-email`) tiene el mismo defecto. **Queda fuera de este plan** y se trata como un ticket aparte (sección 9): cambiar el correo de acceso implica unicidad, verificación (`User.emailVerifiedAt`) y revocación de sesiones, y no conviene mezclarlo.
- El backend no tiene ningún endpoint para cambiar una contraseña. El BFF tampoco tiene ninguna ruta para hacerlo.

## 2. Lo que ya existe y se reutiliza

| Pieza | Dónde | Uso en este plan |
|---|---|---|
| `UserCredential.passwordHash`, `passwordChangedAt`, `failedAttempts`, `lockedUntil` | `packages/db/src/prisma/schema.ts` y diccionario §3.2 | Todo lo necesario ya existe. **No hace falta migración** (sección 6). |
| `PasswordHasher` / `BcryptPasswordHasher` (bcryptjs, 12 rondas) | `core/backend/src/modules/user/...` | Verificar la actual y generar el hash nuevo. |
| Hash ficticio para igualar tiempos | `LoginUseCase.getDummyHash()` | Mismo patrón cuando la credencial no exista. |
| Bloqueo por intentos fallidos (5 intentos, 15 min) | `registerFailedLogin` / `clearFailedLogins`, `auth-session-policy.ts` | Contar los fallos de la contraseña actual. |
| `AuthSessionRepository.revokeAllForUser` | `logout-all` | Revocar sesiones en el mismo cambio. |
| `JwtAuthGuard` consulta la `AuthSession` en cada petición | `core/backend/.../jwt-auth.guard.ts` | En Core, revocar la sesión invalida de inmediato su access token. |
| `RefreshSessionUseCase` rechaza sesiones con `createdAt < passwordChangedAt` | `refresh-session.use-case.ts` | Una segunda barrera que ya funciona. Basta con escribir `passwordChangedAt`. |
| `writeAuditLog(tx, …)` | `common/infrastructure/prisma-audit.writer.ts` | Registrar el cambio en la misma transacción. |
| Server action con cookies HttpOnly (`loginAction`, `setSession`) | `core/frontend/src/features/auth/actions` | Patrón para reemitir la sesión tras el cambio. |

## 3. Dos casos distintos

### 3.1 (a) El propio usuario cambia su contraseña

- Exige la contraseña actual.
- Se ofrece en **Ajustes → Seguridad** (`/settings`), no bajo `/users/[id]`. La identidad sale del token, nunca de un id en la URL.

### 3.2 (b) Un administrador de Core restablece la contraseña de otro usuario

- No pide la contraseña actual del usuario afectado. Exige un permiso específico.
- **Decisión:** la pantalla actual `/users/[id]/change-password` se convierte en este caso. Se renombra en la interfaz a "Restablecer contraseña", sin el campo "contraseña actual".

**Justificación:**

- `/users/[id]` está dentro de la plataforma de administración de Core. Todo su backend pasa por `CoreAccessGuard`, que exige pertenecer a `CORE_ADMIN_ORGANIZATION_ID`.
- Un administrador nunca conoce la contraseña actual de otra persona, así que el campo actual no tiene sentido ahí.
- Si un administrador abre `/users/[id]` con su propio id, la acción redirige al flujo (a). Así nadie cambia su contraseña sin la actual.

## 4. Backend (`core/backend`)

### 4.1 Endpoints

| Caso | Método y ruta | Guards | Respuesta |
|---|---|---|---|
| (a) | `POST /auth/password` | `JwtAuthGuard` (sin `CoreAccessGuard`: vale para cualquier usuario con sesión Core) | `200` con un `AuthResult` nuevo (access y refresh de una sesión nueva), igual que el login |
| (b) | `POST /users/:userId/password-reset` | `JwtAuthGuard` y `CoreAccessGuard` con `@RequireCoreAccess('users:password:reset')` | `204` sin cuerpo |

- Se usa `POST`, y no `PATCH /users/:id`, porque no es una edición de perfil: tiene efectos de seguridad (revoca sesiones y queda auditado).
- **Permiso nuevo `users:password:reset`** en `CoreAccess`, en lugar de reutilizar `users:update`. Editar el nombre o el teléfono de alguien no debe dar el poder de tomar su cuenta.
  - El permiso se da de alta y se asigna desde Core, nunca con SQL directo, como el resto de permisos (ver el plan de datos de HAG-98).

### 4.2 DTO

```ts
// (a) change-own-password.dto.ts
currentPassword: string;  // @IsString @IsNotEmpty, máximo 72 bytes
newPassword: string;      // política 4.3

// (b) reset-user-password.dto.ts
newPassword: string;      // política 4.3
```

El `ValidationPipe` global ya usa `whitelist` y `forbidNonWhitelisted` (`main.ts`): los campos extra se rechazan con 400.

### 4.3 Política de contraseña en el backend

La política se aplica en el backend; la del frontend solo sirve de ayuda visual. Se implementa en una única función de dominio (`password-policy.ts`) que comparten `CreateUserUseCase` y los dos casos nuevos:

- **Longitud mínima de 8 caracteres.**
- **Máximo 72 bytes en UTF-8**, porque bcrypt trunca después de 72 bytes. El `@MaxLength(72)` actual de `create-user.dto.ts` cuenta caracteres, no bytes, y debe corregirse con la misma función.
- **Al menos una mayúscula y un número**, como ya muestra la interfaz.
- **No puede ser igual a la actual.** Se comprueba con `verify(new, passwordHash)`.
- **No puede contener el correo del usuario.**
- El error es `400` con `{ code: 'PASSWORD_POLICY', rules: [...] }`. No incluye la contraseña.

### 4.4 Caso (a): `ChangeOwnPasswordUseCase`

1. Tomar `userId` y `sessionId` del principal del token. Se ignora cualquier id que venga en el cuerpo.
2. Cargar la credencial con `findAuthRecordByUserId`.
   - Si no hay credencial o está borrada, verificar contra el hash ficticio y responder `401` genérico.
3. Si `lockedUntil > now`, responder `423` o `429` con un mensaje genérico ("Inténtalo más tarde") que no indique cuánto falta.
4. Verificar `currentPassword` con `bcrypt.compare`. bcrypt compara en tiempo constante, y el camino "sin credencial" usa el hash ficticio para igualar el costo.
5. **Si la contraseña actual falla:**
   - `registerFailedLogin` con la misma política del login: comparte contador y bloqueo con él, así que quien tenga una sesión robada no puede usarla para adivinar sin límite.
   - Si se alcanza el bloqueo, además `revokeAllForUser`: la sesión robada deja de servir.
   - Respuesta `401` "La contraseña actual no es correcta". No se dice cuántos intentos quedan.
6. Validar la política (4.3).
7. **En una sola transacción:**
   - `passwordHash = hash(newPassword)`, `passwordChangedAt = now`, `failedAttempts = 0`, `lockedUntil = null`.
   - `revokeAllForUser(userId, now)`, que revoca **todas** las sesiones, incluida la actual, en Core y en Dentistry.
   - Crear una `AuthSession` nueva con `createdAt >= passwordChangedAt`.
   - `writeAuditLog`: `action: 'PASSWORD_CHANGED'`, `resource: 'UserCredential'`, `resourceId: credential.id`, `userId`, `organizationId`, `metadata: { method: 'SELF', revokedSessions: n }`. Nunca se guarda el hash ni la contraseña.
8. Emitir el `AuthResult` de la sesión nueva con `AuthSessionIssuer`.

**Por qué revocar también la sesión actual y emitir otra:** `RefreshSessionUseCase` ya rechaza toda sesión creada antes de `passwordChangedAt`, así que conservar la actual la rompería en el siguiente refresh. Una sesión nueva limpia mantiene la regla uniforme: después de un cambio de contraseña no sobrevive ninguna sesión anterior.

### 4.5 Caso (b): `ResetUserPasswordUseCase`

1. **Si `userId` es el del actor:** `403` "Usa el cambio de contraseña de tu cuenta". Así se evita saltarse la contraseña actual.
2. **Si el usuario no existe o está borrado:** `404` genérico.
3. **Protección de cuentas administradoras:** si el usuario afectado pertenece a `CORE_ADMIN_ORGANIZATION_ID`, el actor también necesita `roles:update`. Un administrador con menos permisos no puede tomar la cuenta de otro con más.
4. Validar la política (4.3). No se compara con la actual, porque el administrador no la conoce.
5. **En una sola transacción:**
   - `passwordHash`, `passwordChangedAt = now`, `failedAttempts = 0`, `lockedUntil = null`.
   - `revokeAllForUser(userId)`.
   - `writeAuditLog`: `action: 'PASSWORD_RESET'`, `userId` del afectado, `actorMembershipId` del administrador y `metadata: { method: 'ADMIN', revokedSessions: n }`.
6. La sesión del administrador no se toca.

La contraseña nueva se comunica al usuario por un canal externo. Forzar que la cambie en el siguiente inicio de sesión requeriría una columna `mustChangePassword` que **no está en el diccionario**. Queda como ticket opcional (sección 9), con su actualización del diccionario y su migración.

### 4.6 Limitación de frecuencia

El repositorio no tiene rate limiting. Se propone `@nestjs/throttler` aplicado **solo** a estos endpoints y al login:

- 5 peticiones por minuto por usuario autenticado en el caso (a).
- 10 por minuto por actor en el caso (b).

Si se prefiere no añadir dependencias en este ciclo, el bloqueo de 4.4 cubre la fuerza bruta sobre la contraseña actual, y la limitación queda como ticket propio (HAG-97e).

### 4.7 Mensajes de error

- Siempre en español y sin detalles internos.
- Nunca dicen si un usuario existe en el caso (a), ni cuántos intentos quedan, ni el motivo exacto del bloqueo.
- Los `500` no incluyen trazas.

### 4.8 Ventana residual en Dentistry

`DentistryJwtGuard` solo verifica la firma del JWT y no consulta la `AuthSession`. Tras un cambio:

- Los refresh de Dentistry fallan de inmediato, porque la sesión está revocada.
- Los access tokens de Dentistry ya emitidos siguen valiendo hasta que expiran (`JWT_EXPIRES_IN_SECONDS`, como máximo 1800 s).

Para cerrar esa ventana, el guard de Dentistry tendría que leer `core.AuthSession` por id. Es una lectura por id sin clave foránea cruzada, compatible con la regla Core↔Dentistry. Se propone como ticket aparte (HAG-97f) porque afecta a todas las rutas de Dentistry. Mientras tanto, la ventana es aceptable y queda documentada.

## 5. Frontend (`core/frontend`)

### 5.1 Caso (a): Ajustes → Seguridad

- Nueva vista `features/settings/components/change-own-password-form.tsx` dentro de `/settings`, con los campos actual, nueva y confirmación.
- Validación con `react-hook-form` y `zod`. El esquema usa las mismas reglas que el backend en `features/settings/schemas`, aunque el backend vuelve a validar.
- **Envío mediante una server action `changeOwnPasswordAction`**, no por el proxy genérico:
  - lee el access token de la cookie;
  - llama a `POST /auth/password`;
  - si responde `200`, ejecuta `setSession(result)` con las cookies HttpOnly nuevas de la sesión nueva, igual que `loginAction`;
  - si responde `401` o `423`, devuelve el mensaje del backend;
  - si el backend reporta un bloqueo con revocación, borra las cookies y redirige a `/login`.
- Las server actions de Next validan `Origin` frente a `Host`, lo que cubre CSRF como la verificación `hasValidOrigin` del proxy. Las cookies son `SameSite=Lax` y HttpOnly. El token nunca llega al JavaScript del navegador.
- Tras el éxito: aviso "Contraseña actualizada. Se cerraron tus otras sesiones" y la sesión sigue abierta con las cookies nuevas.

### 5.2 Caso (b): `/users/[id]/change-password`

- Se quita el campo "contraseña actual" y el título pasa a "Restablecer contraseña".
- Se pide confirmación: "Se cerrarán todas las sesiones de esta persona".
- Si `id` es el usuario de la sesión, redirige a `/settings#seguridad`.
- **Llamada por el proxy genérico del BFF**, porque no cambia la sesión del navegador:
  - nueva entrada en `backend-proxy.ts` con `methods: ['POST']` y `pattern: ^users/(UUID)/password-reset$`;
  - las mutaciones ya exigen `Origin` igual al origen propio.
- Hook `useResetUserPassword` en `features/user/hooks`, que llama a `features/user/services`.
- El botón y la ruta solo aparecen si la sesión tiene `users:password:reset`. Es una ayuda visual: el backend decide.
- Se elimina el `setSuccess(true)` ficticio. El estado de éxito sale de la mutación.

## 6. Persistencia (`packages/db`)

- **No hace falta migración.** `UserCredential.passwordChangedAt` ya existe, coincide con el diccionario (§3.2) y ya lo lee `RefreshSessionUseCase`.
- No se añade `tokenVersion`. En Core, `JwtAuthGuard` ya rechaza access tokens de sesiones revocadas, y `passwordChangedAt` cubre los refresh.
- El permiso `users:password:reset` es un **dato**: se crea desde Core y no forma parte del contrato.
- Solo si se aprueba el ticket opcional `mustChangePassword`: se añade al diccionario, se modifica `schema.ts` y se sigue el ciclo de `packages/db/README.md` (`migration:plan` → `test:schema`/`test:semantic` → `migrate` en local → `contract:emit` → `build`). Nunca `db:update` contra QA ni SQL directo contra Neon.

## 7. Pruebas

**Backend** (`core/backend/test/*.test.mjs`, con dobles como `auth-session.test.mjs`):

- **Caso (a):**
  - contraseña actual correcta → hash nuevo, `passwordChangedAt`, todas las sesiones revocadas, sesión nueva emitida y auditoría escrita;
  - actual incorrecta → `401` y `failedAttempts` incrementado;
  - quinto fallo → bloqueo y sesiones revocadas;
  - cuenta bloqueada → rechazo sin verificar;
  - nueva igual a la actual → `400 PASSWORD_POLICY`;
  - más de 72 bytes multibyte → `400`;
  - el refresh de una sesión anterior falla.
- **Caso (b):**
  - sin permiso → `403`;
  - sobre sí mismo → `403`;
  - sobre un administrador de Core sin `roles:update` → `403`;
  - éxito → sesiones del afectado revocadas, sesión del actor intacta y auditoría con `actorMembershipId`.
- **Guard:** un access token de una sesión revocada por el cambio da `401` en Core.
- **HTTP:** cuerpo con campos extra → `400`, y ninguna respuesta incluye `passwordHash`.

**Frontend:** `core/frontend` no tiene tests. Se propone añadir `node --test` como en Dentistry para el esquema zod (que coincida con la política del backend) y la entrada del proxy (método y patrón exactos).

**Recorrido manual:**

- Cambiar la contraseña propia con dos navegadores abiertos: el otro navegador sale en su siguiente petición.
- Restablecer la contraseña de otro usuario: su login viejo falla y el nuevo entra.

## 8. Tickets y orden de ejecución

Cada ticket es un commit atómico con el formato `<type>(<scope>): HAG-XX - …`. Los IDs son provisionales y se asignan en el tablero.

| Orden | Ticket | Alcance | Depende de |
|---|---|---|---|
| 1 | HAG-97a | `password-policy.ts` en el dominio de User, aplicada también a `CreateUserDto` y `CreateUserUseCase` (corrige el límite en bytes), con tests | — |
| 2 | HAG-97b | `POST /auth/password` y `ChangeOwnPasswordUseCase` con transacción, revocación, sesión nueva y auditoría, con tests | a |
| 3 | HAG-97c | `POST /users/:userId/password-reset`, permiso `users:password:reset` en `CoreAccess` y `ResetUserPasswordUseCase`, con tests | a |
| 4 | HAG-97d | Frontend (a): formulario en `/settings` y `changeOwnPasswordAction` con `setSession` | b |
| 5 | HAG-97e | Frontend (b): `/users/[id]/change-password` real, entrada del BFF y hook. Se elimina el éxito ficticio | c |
| 6 | HAG-97f | `@nestjs/throttler` en el login y en los dos endpoints | b, c |
| 7 | HAG-97g (opcional) | `DentistryJwtGuard` comprueba la `AuthSession`: cierra la ventana de 4.8 | — |
| — | Datos | Alta del permiso `users:password:reset` y asignación a los roles administradores desde Core | Antes de probar c y e |

Los tickets b y c pueden avanzar en paralelo una vez cerrado a. Los tickets d y e no tocan los mismos archivos.

## 9. Fuera de este plan

- **Cambio de correo** (`change-email-page.tsx` también finge éxito). Ticket aparte con unicidad, `emailVerifiedAt`, revocación de sesiones y auditoría.
- **"Olvidé mi contraseña"** con un enlace de un solo uso por correo. Necesita un servicio de correo y una tabla de tokens que no está en el diccionario.
- **`mustChangePassword`** para obligar a cambiar la contraseña tras un restablecimiento. Requiere actualizar el diccionario y una migración.
- **Comprobación contra contraseñas filtradas** (por ejemplo, k-anonimato contra HIBP). Implica una llamada externa que hay que valorar antes.

## 10. Riesgos

| Riesgo | Mitigación |
|---|---|
| Revocar la sesión actual desconecta al usuario si falla `setSession` | La sesión nueva se crea en la misma transacción y la server action escribe las cookies antes de responder. Si falla, se redirige a `/login` |
| Un administrador toma la cuenta de otro | Permiso dedicado, prohibición sobre sí mismo, `roles:update` exigido para cuentas de la organización administradora y auditoría con el actor |
| Bloqueo provocado a propósito con una sesión robada | El bloqueo revoca las sesiones (el atacante pierde acceso) y dura 15 minutos, igual que en el login |
| Divergencia entre la política del frontend y la del backend | Una sola función en el backend y un test del esquema zod con los mismos casos |
| Access tokens de Dentistry vivos hasta 30 minutos | Documentado. Se cierra con HAG-97g |
| bcrypt trunca después de 72 bytes | Validar en bytes (HAG-97a) |
