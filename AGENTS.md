# Reglas del repositorio

## Fuentes de referencia

- Arquitectura y convenciones: `README.md`.
- Contrato y migraciones: `packages/db/README.md`.
- Nombres y significado objetivo: `packages/db/docs/target-schema-dictionary.md`.
- Refactor compatible con QA: `packages/db/docs/semantic-standardization-plan.md`.
- Revisar también los AGENTS.md del subdirectorio antes de editarlo; en frontend se mantienen las instrucciones locales de Next.js.

## Nombres de persistencia y dominio

- Schemas PostgreSQL en minúsculas: `core`, `dentistry`.
- Modelos y tablas físicas en inglés, singular y PascalCase: `Patient`, `OrganizationMembership`.
- Columnas físicas y propiedades en camelCase: `patientId`, `createdAt`, `scheduledStartAt`.
- Relaciones singulares/plurales según cardinalidad y contenido real; una colección de asociaciones no se presenta como si contuviera entidades destino directamente.
- Instantes con sufijo At; fechas civiles con Date; unidades explícitas como Minor, Minutes y Bytes.
- Mantener los nombres de dominio definidos en el diccionario; no inventar sinónimos por módulo.
- No confundir identidad global User, pertenencia OrganizationMembership, asignación comercial OrganizationPlanAssignment, cita Appointment y atención ClinicalEncounter.
- Los nombres existentes pendientes de migración no se corrigen incidentalmente en otra tarea.

## Contrato compartido y QA

- `packages/db` es el único dueño del contrato y sus migraciones. Ambos backends consumen @app/db; no crear schemas paralelos.
- No editar a mano JSON/d.ts generados para arreglar tipos. Regenerarlos con la herramienta del paquete cuando corresponda al alcance autorizado.
- No reescribir migraciones/snapshots históricos ya aplicados para borrar vocabulario antiguo. Añadir la migración correspondiente.
- Conservar la regla actual de referencias Core↔Dentistry por id sin FK físicas cruzadas, salvo cambio arquitectónico explícito.
- Un rename incluye referencias/imports/exports/DI, queries, mappers, DTO, BFF, clientes, pruebas y constraints codificadas.
- No reemplazar globalmente términos como Authorization, Session, ClinicalHistory, startsAt o active: pueden tener significados/protocolos diferentes.
- En la estandarización de QA, no mezclar retiros de columnas, tipos nuevos, reglas de acceso, módulos futuros, actualizaciones de dependencias o cambios visuales.
- La existencia del diccionario o del plan no es una orden para ejecutar migraciones, reset o despliegues. Trabajar dentro de la tarea autorizada y comprobar el entorno antes de cualquier ejecución.
- No ejecutar db:update/db sign contra QA/base compartida ni forzar markers para ocultar diferencias.
- Mantener coherentes ambos backends, el paquete @app/db y los dos frontends al cambiar contratos. Revertir solo el código no recupera una BD ya renombrada.

## Verificación y entregas

- Registrar baseline y distinguir fallos previos de regresiones introducidas.
- Ejecutar verificaciones apropiadas a los cambios; no afirmar que QA/tests pasan si no se comprobaron.
- Los tests de Dentistry consumen dist: compilar su backend antes de ejecutarlos. Los tests de Core ya incluyen build en su script.
- Los scripts lint de backend usan --fix; no tratarlos como verificaciones de solo lectura.
- En renombres de archivos verificar mayúsculas/minúsculas e imports ESM .js para el entorno Linux/Docker.
- Preservar cambios ajenos del workspace y separar tareas por propiedad de archivos. El plan contiene paquetes de agentes, no una orden de delegación automática.

## Políticas de Git y Commits Atómicos

- Cada agente debe realizar un commit atómico por ticket completado antes de marcar la tarea como finalizada (`act: "done"`).
- Formato obligatorio: `<type>(<scope>): <id-ticket> - <descripción>` (ej. `feat(ui): HAG-65 - Ordenamiento prioritario y badge Vencida`).
- Quality Gate: Nunca hacer commit sin antes validar que `tsc --noEmit` pase con 0 errores y que los tests pertinentes estén 100% en verde.
- No dejar el workspace sucio con archivos temporales, scripts de scratch o cambios sin commitear.
- Al mantener commits atómicos y certificados, cualquier regresión puede revertirse limpiamente con `git revert <hash>` sin afectar otros módulos.

## Prohibición de SQL Directo en Neon y Procedimiento Canónico de DB

- PROHIBIDO TERMINANTEMENTE ejecutar scripts SQL directamente contra Neon DB (vía consola web, psql o archivos `.sql` sueltos).
- Todo cambio de modelo o persistencia debe originarse en `packages/db` y seguir el ciclo documentado en `packages/db/README.md`:
  1. Modificar `packages/db/src/prisma/schema.ts`.
  2. Ejecutar `npm run migration:plan` en `packages/db`.
  3. Ejecutar `npm run test:schema` y `npm run test:semantic`.
  4. Aplicar la migración con `npm run migrate` (o `npm run db:update` en entorno local).
  5. Ejecutar `npm run contract:emit` y `npm run build` en `packages/db`.
  6. Recompilar los backends dependientes para verificar tipos.

## Higiene Estricta de Imports y Variables No Usadas (HARNESS-RULE-02)

- **Organize Imports Obligatorio:** Antes de solicitar el cierre de ticket (`act: 'done'`), cada agente debe aplicar el equivalente a "Organize Imports": eliminar cualquier importación o variable que haya quedado sin uso tras sus modificaciones. El Quality Gate fallará si detecta imports huérfanos.
- **Parámetros y Variables:** Si un parámetro es requerido por contrato pero no se usa, debe prefijarse con guion bajo (`_req`, `_event`). Si es una variable local y no se usa, debe eliminarse.
- **Validación Pre-Commit:** Antes de cada commit, ejecutar sobre los archivos modificados:
  - `npx eslint --fix <archivos-modificados>`
  - `npx eslint <archivos-modificados>` (o `npm run lint:check` en el paquete): la configuración de cada paquete ya activa `unused-imports/no-unused-imports` y `unused-imports/no-unused-vars` como error con la convención del guion bajo. No añadir `--rule "@typescript-eslint/no-unused-vars: error"`: duplica avisos y marca `_req`/`_e`.
- **Rol Quality & Hygiene Officer (Quality Gatekeeper — Kevin `kevin-mw24f2fi` / Angela `angela-mw1m45tq`):** Revisará `git diff --name-only` / `git show --name-only` y ejercerá **Veto inmediato** rechazando cualquier tarea que deje imports zombis o errores de `unused-imports/no-unused-imports` / `unused-imports/no-unused-vars`.


