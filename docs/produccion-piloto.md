# Seed de producción y traslado de UnoDent

Usa una base en el proyecto Neon de producción y la base `dev` configurada en `packages/db/.env` como origen. El comando se ejecuta desde una máquina de administración con acceso a ambas bases. La importación se limita a UnoDent (`01a1ffa8-cf66-713e-8850-b3e99b150c10`).

## 1. Preparar la conexión

En el proyecto **de producción** de Neon, abre **Connect**. Elige la rama y la base de producción. Para el bootstrap usa la conexión directa con un rol que pueda aplicar las migraciones y escribir en `core` y `dentistry`. El nombre de la base debe ser distinto de `dev`.

Crea el archivo con permisos privados. Este ejemplo usa **Descargas**. Si ya guardaste `pilot.env` en la raíz de `core-app`, usa `PILOT_ENV="$PWD/pilot.env"`. Esa ruta está excluida de Git y Docker.

```bash
PILOT_ENV="$HOME/Descargas/pilot.env"
touch "$PILOT_ENV"
chmod 600 "$PILOT_ENV"
${EDITOR:-nano} "$PILOT_ENV"
```

Escribe estas cuatro variables con valores reales. Usa un correo administrador distinto al usuario de UnoDent y dos contraseñas iniciales diferentes.

```dotenv
DATABASE_URL="postgresql://USUARIO:CLAVE@HOST.neon.tech/BASE_PROD?sslmode=verify-full"
PILOT_ADMIN_EMAIL="correo-del-administrador"
PILOT_ADMIN_PASSWORD="contraseña-inicial-de-core"
UNODENT_INITIAL_PASSWORD="contraseña-inicial-del-usuario-de-unodent"
```

## 2. Preparar y verificar el esquema

Desde la raíz de `core-app`, comprueba primero el estado de la base. Eliminar `DATABASE_URL` del entorno heredado permite que Prisma lea el valor del archivo elegido.

```bash
env -u DATABASE_URL DOTENV_CONFIG_PATH="$PILOT_ENV" npm --prefix packages/db run migration:status
```

En una base nueva sin marcador y con los esquemas vacíos, usa la inicialización del contrato actual. Confirma en la previsualización que las operaciones son aditivas antes de aplicar.

```bash
env -u DATABASE_URL DOTENV_CONFIG_PATH="$PILOT_ENV" npm --prefix packages/db run db:init -- --dry-run
env -u DATABASE_URL DOTENV_CONFIG_PATH="$PILOT_ENV" npm --prefix packages/db run db:init
```

Para una base con marcador y migraciones pendientes, usa `migrate -- --show --from @db` y luego `migrate` con la misma conexión. Si el estado dice `Up to date`, verifica directamente.

```bash
env -u DATABASE_URL DOTENV_CONFIG_PATH="$PILOT_ENV" npm --prefix packages/db run db:verify
npm --prefix packages/db run build
npm --prefix core/backend run build
```

La existencia de los esquemas de PostgreSQL por sí sola no acredita que tengan las tablas y el marcador del contrato. Si el plan detecta estructuras previas incompatibles, revisa la diferencia antes de ejecutar el seed.

## 3. Previsualizar y aplicar

```bash
npm --prefix core/backend run seed:production -- --prod-env "$PILOT_ENV"
```

La previsualización imprime los nombres de las bases, los permisos por crear, los conteos de UnoDent y el ID administrador de Core. Confirma que el volumen coincida con el corte. Si el usuario sigue trabajando en `dev`, acuerda una pausa de escrituras antes de la aplicación final y vuelve a previsualizar.

```bash
npm --prefix core/backend run seed:production -- --prod-env "$PILOT_ENV" --apply
```

La aplicación usa una transacción en el destino. Crea la organización administradora, su primer usuario, el catálogo de permisos y la copia de UnoDent con sus roles, sucursales, pacientes, atenciones, tratamientos, pagos y asignación de plan. Mantiene la baja lógica de los pacientes y crea una credencial nueva para la cuenta activa de UnoDent. La marca de importación permite repetir el comando sin volver a copiar la clínica ni cambiar su contraseña. Las sesiones y vinculaciones con Google se crean en destino por sus flujos habituales.

## 4. Validar el piloto

- Configura `CORE_ADMIN_ORGANIZATION_ID` en Core Backend con `coreAdminOrganizationId` del resultado. Los dos backends de producción deben apuntar a la misma base Neon de producción.
- Entra a Core con su usuario de plataforma y comprueba que aparece UnoDent con su plan y su vigencia original.
- Entra a Dentistry con la cuenta de UnoDent y su nueva contraseña. Comprueba la sucursal, algunos pacientes con atenciones y sus pagos. Después, habilita el acceso de la clínica al entorno de producción.
- Vuelve a previsualizar para comprobar que el comando reconoce la importación como `already_imported`. Guarda el resumen operativo y entrega las nuevas credenciales por un canal privado.
