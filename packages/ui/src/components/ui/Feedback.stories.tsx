import type { Meta, StoryObj } from "@storybook/react";
import { NotificationProvider, useToasts } from "./Notifications";
import { Skeleton } from "./Skeleton";
import { Button } from "./Button";

export default { title: "UI/Carga y notificaciones" } satisfies Meta;

export const Carga: StoryObj = {
  render: () => (
    <div className="workspace grid gap-5 p-5 md:grid-cols-2">
      {(["table", "form", "patient", "agenda", "odontogram", "dashboard", "card"] as const).map((layout) => (
        <section key={layout}>
          <h2 className="workspace-heading mb-2">{layout}</h2>
          <Skeleton layout={layout} message="Cargando contenido…" />
        </section>
      ))}
    </div>
  ),
};

function Examples() {
  const { pushToast, dismissToast } = useToasts();
  return (
    <div className="workspace flex flex-wrap gap-2 p-5">
      <Button onClick={() => pushToast("Servicio creado.")}>Éxito</Button>
      <Button onClick={() => pushToast("Catálogo actualizado.", "info")}>Información</Button>
      <Button onClick={() => pushToast("Revisa los cambios pendientes.", "warning")}>Aviso</Button>
      <Button
        onClick={() =>
          pushToast("Error de conexión.", "danger", {
            label: "Reintentar",
            run: () => pushToast("Conexión restablecida."),
          })
        }
      >
        Error
      </Button>
      <Button
        onClick={() => {
          const id = pushToast("Guardando…", "pending");
          setTimeout(() => dismissToast(id), 2000);
        }}
      >
        En proceso
      </Button>
    </div>
  );
}

export const Avisos: StoryObj = {
  render: () => (
    <NotificationProvider>
      <Examples />
    </NotificationProvider>
  ),
};
