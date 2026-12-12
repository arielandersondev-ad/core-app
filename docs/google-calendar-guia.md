# Google Calendar para Dentistry

Cada profesional puede conectar una cuenta de Google desde **Mi perfil**. La integración crea un calendario secundario llamado **Mis citas de Dentistry**. Dentistry sigue siendo la fuente de verdad. Los eventos llevan un título genérico, inicio, fin y zona horaria de la sucursal. Google recibe una referencia técnica opaca para reconocer la copia. No se envían nombres, documentos, teléfonos, motivos, notas ni invitados.

## Configurar Google Cloud

1. Crea un proyecto en [Google Cloud Console](https://console.cloud.google.com/) y habilita [Google Calendar API](https://console.cloud.google.com/apis/library/calendar-json.googleapis.com).
2. En **Google Auth Platform**, configura **Branding** y **Audience**. Para un piloto con cuentas Gmail o cuentas de varias organizaciones, elige **External**, deja el estado en **Testing** y añade los correos de los odontólogos como usuarios de prueba. Usa **Internal** solo si todos pertenecen a la misma organización de Google Workspace y tu proyecto admite esa opción.
3. En **Data Access**, declara `openid`, el permiso de correo `https://www.googleapis.com/auth/userinfo.email` (el flujo lo solicita con el alias `email`) y `https://www.googleapis.com/auth/calendar.app.created`. Este último permite crear un calendario secundario y administrar sus eventos. Consulta en esa pantalla la clasificación efectiva y los requisitos de publicación de tu proyecto. [Permisos de Calendar](https://developers.google.com/workspace/calendar/api/auth) · [Verificación de OAuth](https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification)
4. En **Clients**, crea un cliente OAuth de tipo **Web application**. En **Authorized redirect URIs**, agrega la URL exacta del **frontend de Dentistry** con la ruta del callback. Ejemplos:

   - Local: `http://localhost:3001/api/integrations/google-calendar/callback`.
   - Producción: `https://dentistry.tu-dominio.com/api/integrations/google-calendar/callback`.

   Usa el mismo host y puerto al abrir Mi perfil. Google compara la URI completa. En producción usa HTTPS y completa los requisitos de marca, dominios y privacidad que indique la consola. Un proyecto externo en **Testing** emite tokens de renovación para Calendar que vencen a los siete días. [OAuth para servidor web](https://developers.google.com/identity/protocols/oauth2/web-server) · [Vencimiento de tokens](https://developers.google.com/identity/protocols/oauth2/#expiration)

## Configurar el proyecto

En el entorno de **`dentistry/backend`**, configura las cuatro variables en conjunto. El origen de la URI tiene que figurar en `FRONTEND_URL`. Genera la clave con `openssl rand -base64 32` y conserva la misma clave entre reinicios e instancias del mismo entorno. Usa claves distintas en cada entorno y guárdalas junto al secreto OAuth en el gestor de secretos del despliegue.

```dotenv
FRONTEND_URL="http://localhost:3001"
GOOGLE_CALENDAR_CLIENT_ID="cliente-del-proyecto.apps.googleusercontent.com"
GOOGLE_CALENDAR_CLIENT_SECRET="secreto-del-cliente"
GOOGLE_CALENDAR_REDIRECT_URI="http://localhost:3001/api/integrations/google-calendar/callback"
GOOGLE_CALENDAR_ENCRYPTION_KEY="clave-base64-de-32-bytes"
```

El frontend usa la configuración normal de Dentistry, incluidos `DENTISTRY_API_URL` y `AUTH_API_URL`. Para el ejemplo local, ejecútalo con `npm --prefix dentistry/frontend run dev -- --port 3001`. El proceso que sincroniza se ejecuta dentro del backend en segundo plano, por lo que el backend debe permanecer activo. Si omites las cuatro variables, la conexión queda deshabilitada.

Para un entorno autorizado y con el contrato previo aplicado, verifica primero la conexión seleccionada por `packages/db`. La migración aditiva de esta entrega es `20261211T1552_google_calendar_connection`. Usa el [procedimiento del paquete](../packages/db/README.md) para revisar el estado y aplicar el grafo que corresponda al entorno. Ejecuta los comandos desde la raíz:

```bash
npm --prefix packages/db run migration:status
npm --prefix packages/db run migrate -- --show --from db --to 20261211T1552_google_calendar_connection
npm --prefix packages/db run migrate -- --to 20261211T1552_google_calendar_connection
npm --prefix packages/db run db:verify
npm --prefix packages/db run build
npm --prefix dentistry/backend run build
npm --prefix dentistry/frontend run build
```

## Habilitar una organización desde Core

1. En **Planes de suscripción**, edita el plan de Dentistry y marca **Agenda y citas** y **Sincronización con Google Calendar**. Guarda el plan.
2. Para una organización con una asignación vigente que ya incluye Agenda, ve a **Asignaciones por organización** y pulsa **Activar Google Calendar** en su fila. La acción copia solo esa función del catálogo y conserva vigencia, renovaciones, cupos y las demás funciones. Las nuevas asignaciones ya toman la configuración del catálogo.
3. Comprueba que cada odontólogo tenga una membresía activa, sucursal asignada y los permisos `dentistry:appointments:read` y `dentistry:encounters:create`. La cuenta de Google se vincula individualmente por organización, desde **Mi perfil**.

Para retirar la función de una asignación vigente, desmárcala en el catálogo y pulsa **Quitar Google Calendar** en la fila correspondiente. Al faltar la función o vencer el plan, la sincronización se pausa; las copias ya publicadas permanecen en Google. Si la persona aún tiene acceso a **Mi perfil**, puede desconectar y pedir que se retiren sus citas futuras. También puede revocar el acceso desde su cuenta de Google. Si se reactiva el acceso y la autorización de Google sigue vigente, Dentistry retoma la sincronización sin exigir una conexión nueva.

## Probar la conexión

1. Inicia sesión en Dentistry como odontólogo y entra en **Mi perfil → Google Calendar → Conectar Google Calendar**. Elige tu cuenta, acepta el permiso y comprueba el calendario secundario en Google.
2. Repite con un segundo odontólogo usando otra cuenta de Google. En la misma sucursal, agenda una cita futura para cada profesional y deja una sin asignar. Confirma que cada calendario recibe solo la cita propia. La sincronización automática comprueba conexiones aproximadamente cada dos minutos, según la cola.
3. Cancela una cita desde Dentistry. Comprueba que se retira de Google. Si eliminas o mueves un evento exportado directamente en Google, pulsa **Volver a sincronizar**. Dentistry vuelve a proyectar su estado.
4. En **Mi perfil**, verifica la última sincronización. Si revocas el permiso desde Google, el perfil te pedirá **Reconectar Google Calendar** cuando el backend detecte la revocación.
5. Pulsa **Desconectar**. Puedes conservar las copias o pedir que se retiren las futuras, mientras Google aún permita el acceso. Si revocaste el permiso antes, puedes reconectar la misma cuenta para completar la retirada o eliminar el calendario secundario desde Google. No se borran eventos que hayas creado por tu cuenta.

## Diagnóstico

| Síntoma | Qué comprobar |
| --- | --- |
| `redirect_uri_mismatch` | La URI de Google Cloud coincide con `GOOGLE_CALENDAR_REDIRECT_URI` y con el origen desde el que abriste Dentistry. |
| Google rechaza una cuenta de prueba | La dirección figura en **Audience → Test users** del proyecto correcto y el administrador de Workspace permite la aplicación. |
| No aparece Google Calendar en Mi perfil | Revisa las cuatro variables del backend, que la asignación vigente incluya Agenda y Google Calendar, los permisos del profesional y su vínculo a la sucursal. |
| Aparece «Reconectar Google Calendar» | Autoriza otra vez con la misma cuenta. En un piloto externo, comprueba si venció el plazo de siete días. |
| No aparece una cita | Confirma que es futura, está vigente y asignada al odontólogo vinculado. Comprueba también la hora de la última sincronización en Mi perfil. |

Las citas y su agenda siguen funcionando si Google está caído. Los cambios de horario o profesional se reflejan cuando cambie la cita de origen. La integración no agrega una pantalla ni un endpoint para efectuar esos cambios.
