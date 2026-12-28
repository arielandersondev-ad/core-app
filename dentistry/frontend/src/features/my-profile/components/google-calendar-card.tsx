"use client";

import { Icon, IconButton } from "@app/ui/icons";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { requestJson } from "@/infrastructure/http/request-json";
import { connectGoogleCalendar } from "@/features/my-profile/actions/connect-google-calendar";

type CalendarStatus = {
  available: boolean;
  status?: "DISCONNECTED" | "ACTIVE" | "RECONNECT_REQUIRED" | "DISCONNECTING";
  accountEmail?: string | null;
  lastSyncedAt?: string | null;
  errorCode?: string | null;
  cleanupPending?: boolean;
  pauseReason?: "PLAN_NOT_INCLUDED" | "PRACTITIONER_INELIGIBLE" | null;
};

const endpoint = "/api/dentistry/integrations/google-calendar";
const redirectMessages: Record<string, string> = {
  connected: "Cuenta vinculada. La sincronización se realizará en unos momentos.",
  denied: "Se canceló la autorización de Google.",
  error: "No se pudo vincular Google Calendar. Inténtalo otra vez.",
  "session-ended": "Vuelve a iniciar sesión y conecta Google Calendar otra vez.",
  "different-account": "Selecciona la misma cuenta de Google que ya estaba vinculada.",
  "plan-unavailable": "El plan vigente de tu organización no incluye Google Calendar.",
};
const buttonClass = "inline-flex items-center justify-center gap-2 min-h-11 rounded-md border border-border px-3 py-2 text-sm font-medium disabled:opacity-50";

export function GoogleCalendarCard({ result, membershipId, organizationId }: {
  result?: string;
  membershipId: string;
  organizationId: string;
}) {
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [removeUpcomingEvents, setRemoveUpcomingEvents] = useState(true);
  const queryClient = useQueryClient();
  const queryKey = [endpoint, organizationId, membershipId];
  const status = useQuery({
    queryKey,
    queryFn: ({ signal }) => requestJson<CalendarStatus>(endpoint, { signal }),
    refetchInterval: (query) => query.state.data?.available ? 10_000 : false,
    retry: false,
  });
  const connect = useMutation({
    mutationFn: connectGoogleCalendar,
    onSuccess: (outcome) => {
      if (outcome.url) window.location.assign(outcome.url);
      else setNotice(outcome.error ?? "No se pudo conectar Google Calendar.");
    },
    onError: () => setNotice("No se pudo conectar Google Calendar."),
  });
  const operation = useMutation({
    mutationFn: (action: "sync" | "disconnect") => requestJson(endpoint + "/" + action, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(action === "disconnect" ? { removeUpcomingEvents } : {}),
    }),
    onSuccess: (_, action) => {
      setConfirmDisconnect(false);
      setNotice(action === "sync" ? "Se solicitó una nueva sincronización." : "Se solicitó la desconexión.");
      return queryClient.invalidateQueries({ queryKey });
    },
    onError: () => setNotice("No se pudo completar la solicitud. Inténtalo nuevamente."),
  });
  const connection = status.data;
  const redirectNotice = result && Object.hasOwn(redirectMessages, result) ? redirectMessages[result] : null;
  if (!connection?.available && !redirectNotice) return null;
  const active = connection?.status === "ACTIVE";
  const reconnect = connection?.status === "RECONNECT_REQUIRED";
  const disconnecting = connection?.status === "DISCONNECTING";
  const busy = connect.isPending || operation.isPending;
  const paused = Boolean(connection?.pauseReason);
  const canConnect = connection?.status === "DISCONNECTED" || (reconnect && (!paused || connection.cleanupPending));

  return (
    <section aria-labelledby="google-calendar-heading" className="ui-surface p-4 sm:p-6">
      <h2 id="google-calendar-heading" className="mb-2 workspace-heading flex items-center gap-2">
        <Icon name="googleCalendar" size={30} /> Google Calendar
      </h2>
      {connection?.available && (
        <span className="mb-2 inline-flex items-center gap-1.5 rounded-full border border-border px-2 py-1 text-xs">
          <Icon size={15} name={paused || reconnect || connection.errorCode ? "warning" : disconnecting ? "clock" : active ? "check" : "calendar"} />
          {disconnecting ? "Desconectando" : paused ? "En pausa" : reconnect ? "Requiere reconexión"
            : connection.errorCode === "SYNC_RETRYING" ? "Reintentando" : active ? "Conectado" : "Sin conectar"}
        </span>
      )}
      <p className="mb-3 text-sm text-muted">Sincroniza tus citas en un calendario separado.</p>
      {(notice || redirectNotice) && <p role="status" className="mb-3 text-sm">{notice || redirectNotice}</p>}
      {connection?.accountEmail && <p className="mb-2 break-all text-sm">{connection.accountEmail}</p>}
      {connection?.lastSyncedAt && (
        <p className="mb-2 text-sm text-muted">
          Última sincronización: {new Date(connection.lastSyncedAt).toLocaleString("es-BO")}
        </p>
      )}
      {paused && <p role="status" className="mb-2 text-sm">{connection?.pauseReason === "PLAN_NOT_INCLUDED"
        ? "Sincronización pausada. El plan vigente de tu organización no incluye Google Calendar."
        : "Sincronización pausada. Tu membresía ya no tiene acceso a la agenda."}</p>}
      {active && !paused && !connection.lastSyncedAt && <p className="mb-2 text-sm">Primera sincronización pendiente.</p>}
      {!paused && connection?.errorCode === "SYNC_RETRYING" && <p className="mb-2 text-sm">Google Calendar no respondió. Volveremos a intentarlo.</p>}
      {reconnect && (!paused || connection.cleanupPending) && <p className="mb-2 text-sm">{connection.cleanupPending
        ? "Reconecta la misma cuenta para retirar las citas futuras, o desconecta conservándolas."
        : "Reconecta tu cuenta para reanudar la sincronización."}</p>}
      {disconnecting && <p className="mb-2 text-sm" role="status">Desconexión en curso.</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        {canConnect && (
          <button type="button" className={buttonClass} disabled={busy} onClick={() => connect.mutate()}>
            <Icon name="google" /> {reconnect ? "Reconectar cuenta" : "Conectar cuenta"}
          </button>
        )}
        {active && !paused && <IconButton name="refresh" label="Volver a sincronizar Google Calendar" disabled={busy} onClick={() => operation.mutate("sync")} />}
        {(active || reconnect) && !confirmDisconnect && (
          <button type="button" className={buttonClass} disabled={busy} onClick={() => {
            setRemoveUpcomingEvents(!reconnect);
            setConfirmDisconnect(true);
          }}>Desconectar</button>
        )}
      </div>
      {confirmDisconnect && (
        <div className="mt-3 grid gap-2">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={removeUpcomingEvents} onChange={(event) => setRemoveUpcomingEvents(event.target.checked)} />
            Retirar las citas futuras publicadas en Google
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={buttonClass} disabled={busy} onClick={() => operation.mutate("disconnect")}>Confirmar desconexión</button>
            <button type="button" className={buttonClass} disabled={busy} onClick={() => setConfirmDisconnect(false)}>Cancelar</button>
          </div>
        </div>
      )}
    </section>
  );
}
