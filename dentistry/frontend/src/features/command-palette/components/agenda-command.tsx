"use client";

import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ConfirmDialog } from "@app/ui/confirm";
import { Icon } from "@app/ui/icons";
import { useAuthenticatedSession } from "@/infrastructure/auth/authenticated-session";
import { fetchAppointmentById, fetchAppointments, type AppointmentDto, type ListAppointmentsParams } from "@/modules/clinic/api/appointments";
import { EditAppointmentDetails } from "@/modules/clinic/components/EditAppointmentDetails";
import { appointmentQueryKeys, useCancelAppointment } from "@/modules/clinic/hooks/use-appointments";
import { usePractitioners } from "@/modules/clinic/hooks/use-practitioners";
import { hourRangeStorageKey, parseHourRange, useStoredValue } from "@/modules/clinic/views/agenda/agenda-preferences";
import { agendaHref } from "@/modules/clinic/views/agenda/agenda-url";
import { statusMap } from "@/modules/clinic/views/agenda/hooks/useAgendaAppointments";
import { statusLabels } from "@/modules/clinic/views/agenda/model";
import { Button, ResponsiveModal } from "@/shared/components/ui";
import { useTimeZoneResolver } from "@/shared/time/use-time-zone";
import { civilDateIn, timeIn, todayIn } from "@/shared/time/zoned-time";
import { CATALOG } from "../command-catalog";
import type { CommandOutcome } from "../registry";
import { appointmentMatches, freeIntervals, proposedSchedule } from "../utils/agenda-actions";
import { civilDateLabel, slotText } from "../utils/command-flow";
import { matchPractitioner } from "../utils/command-matching";

type Props = {
  command: Extract<CommandOutcome, { kind: "agenda" }>;
  close: () => void;
};

function label(row: AppointmentDto, zone: string) {
  return civilDateLabel(civilDateIn(row.scheduledStartAt, zone), true) + " · " + timeIn(row.scheduledStartAt, zone);
}

export default function AgendaCommand({ command, close }: Props) {
  const { intent, slots, patient } = command;
  const session = useAuthenticatedSession();
  const router = useRouter();
  const branch = session.context.activeBranch;
  const branchId = branch?.id ?? session.context.branchIds[0];
  const zone = useTimeZoneResolver()(branchId);
  const [opened] = useState(() => new Date());
  const [selected, select] = useState<AppointmentDto | null>(null);
  const [hours] = useStoredValue(hourRangeStorageKey(session.user.id));
  const spoken = slotText(slots, "practitionerName");
  const directory = usePractitioners(branchId, { enabled: !!spoken && !!branchId });
  const professional = matchPractitioner(spoken, directory.data ?? []);
  const practitionerMembershipId = patient ? undefined : spoken ? professional?.membershipId : session.context.membershipId;
  const day = slotText(slots, "date");
  const date = day ?? todayIn(zone, opened);
  const availability = intent === "agenda.availability";
  const summary = intent === "agenda.summary";
  const params: ListAppointmentsParams = {
    branchId, practitionerMembershipId, patientId: patient?.id,
    ...(availability ? { startDate: date, endDate: date, overlaps: "1" }
      : summary || day ? { date } : { startDate: opened.toISOString() }),
  };
  const list = useQuery({
    queryKey: appointmentQueryKeys.list(params),
    queryFn: () => fetchAppointments(params),
    enabled: !!branchId && !!(patient || practitionerMembershipId),
    refetchOnMount: "always",
  });
  const info = CATALOG[intent];
  const subtitle = [branch?.name, patient?.label ?? professional?.displayName ?? (spoken || "Mi agenda"),
    day || availability || summary ? civilDateLabel(date, true) : "Próximas citas"].filter(Boolean).join(" · ");

  function results() {
    if (!branchId) return <p>Selecciona una sucursal para consultar la agenda.</p>;
    if (spoken && directory.isPending) return <p role="status">Buscando profesional…</p>;
    if (spoken && directory.isError) return <p role="alert">No se pudo consultar el directorio.</p>;
    if (spoken && !professional) return <p>Indica el nombre y apellido de un único profesional.</p>;
    if (!patient && !practitionerMembershipId) return <p>Selecciona un profesional en la agenda.</p>;
    if (list.isError) return <Button onClick={() => void list.refetch()}>Reintentar consulta</Button>;
    if (!list.data || list.isFetching) return <p role="status">Consultando la agenda…</p>;
    const limited = list.data.length >= 500;
    if (availability) {
      if (limited) return <p>Hay demasiadas citas para calcular los huecos con precisión.</p>;
      const minutes = typeof slots.durationMinutes === "number" ? slots.durationMinutes : undefined;
      const gaps = freeIntervals(list.data, date, zone, parseHourRange(hours), opened.getTime(), minutes);
      return <>
        <p>Huecos estimados en el horario visible de esta sucursal{minutes ? " de al menos " + minutes + " min" : ""}. Confirma la disponibilidad al agendar.</p>
        <div className="flex flex-wrap gap-2">
          {gaps?.length ? gaps.map(gap => <span key={gap} className="rounded-lg border border-border px-3 py-2 font-medium tabular-nums">{gap}</span>)
            : <p>{gaps ? "Sin huecos disponibles." : "No se pudo calcular el horario local."}</p>}
        </div>
        <Button onClick={() => { router.push(agendaHref({ date, practitionerMembershipId })); close(); }}>Ver agenda</Button>
      </>;
    }
    const rows = list.data.filter(row => appointmentMatches(row, intent, opened.getTime(), zone, slotText(slots, "time")));
    const counts = new Map<string, number>();
    if (summary) for (const row of rows) {
      const status = statusLabels[statusMap[row.status]];
      counts.set(status, (counts.get(status) ?? 0) + 1);
    }
    const visible = intent === "agenda.next" ? rows.slice(0, 1) : rows;
    return <>
      {limited && <p role="alert">Resultados parciales. Se alcanzó el límite de 500 citas.</p>}
      {summary && <p className="font-medium">{rows.length} {rows.length === 1 ? "cita" : "citas"}{rows.length > 0 && " · "}{[...counts].map(([status, count]) => status + " (" + count + ")").join(" · ")}</p>}
      {!visible.length && <p>No se encontraron citas que coincidan.</p>}
      {visible.map(row => (
        <button key={row.id} type="button" className="flex w-full items-center justify-between gap-3 rounded-xl border border-border p-3 text-left hover:bg-muted focus-visible:outline-ring"
          onClick={() => {
            if (intent === "appointment.cancel" || intent === "appointment.reschedule") return select(row);
            const href = agendaHref({ date: civilDateIn(row.scheduledStartAt, zone), practitionerMembershipId: row.practitionerMembershipId ?? undefined });
            router.push(href + "&citaId=" + encodeURIComponent(row.id));
            close();
          }}>
          <span className="min-w-0 break-words">
            <strong className="block">{row.patientName || row.personName || patient?.label || "Cita"}</strong>
            {label(row, zone)} · {statusLabels[statusMap[row.status]]}
            {row.reason && <span className="block text-xs">{row.reason}</span>}
          </span>
          <Icon name={info.icon} />
        </button>
      ))}
    </>;
  }

  if (selected) return <Review command={command} selected={selected} zone={zone} close={close} back={() => select(null)} />;
  return <ResponsiveModal open forceMode="modal" title={info.title} eyebrow={subtitle} icon={<Icon name={info.icon} />} onClose={close}>
    <div className="space-y-3 text-sm">{results()}</div>
  </ResponsiveModal>;
}

function Review({ command, selected, zone, close, back }: Props & { selected: AppointmentDto; zone: string; back: () => void }) {
  const cancel = useCancelAppointment();
  const detail = useQuery({
    queryKey: appointmentQueryKeys.detail(selected.id),
    queryFn: () => fetchAppointmentById(selected.id),
    refetchOnWindowFocus: false,
    refetchOnMount: "always",
  });
  const row = detail.data;
  const description = command.patient?.label + " · " + label(selected, zone);
  const info = CATALOG[command.intent];
  const ready = !detail.isError && row && row.id === selected.id && row.branchId === selected.branchId &&
    row.patientId === command.patient?.id && row.rowVersion === selected.rowVersion &&
    row.scheduledStartAt === selected.scheduledStartAt && row.status === selected.status;
  if (ready && detail.isFetchedAfterMount && command.intent === "appointment.cancel") {
    return <ConfirmDialog title="Cancelar cita" description={description} confirmLabel="Confirmar cancelación"
      reasonLabel="Motivo de cancelación" busy={cancel.isPending} error={cancel.error?.message} onCancel={back}
      onConfirm={reason => { if (reason) cancel.mutate({ id: row.id, payload: { reason } }, { onSuccess: close }); }} />;
  }
  const schedule = ready ? proposedSchedule(row, zone, slotText(command.slots, "targetDate"), slotText(command.slots, "targetTime")) : null;
  return <ResponsiveModal open forceMode="modal" title={info.title} eyebrow={description} onClose={back}>
    {!detail.isFetchedAfterMount ? <p role="status">Verificando cita…</p>
      : !ready || row.rowVersion === undefined ? <p role="alert">No se pudo verificar la cita. Vuelve a consultar la agenda.</p>
      : !schedule ? <p role="alert">La hora indicada no existe en la zona de la sucursal.</p>
      : <EditAppointmentDetails appointment={row} initialSchedule={schedule} timeZone={zone} rowVersion={row.rowVersion} onCancel={back} onSaved={close} />}
  </ResponsiveModal>;
}
