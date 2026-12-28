"use client";

import { useState, type FormEvent } from "react";
import { Button, Select } from "@/shared/components/ui";
import { civilDateIn, timeIn, wallTimeToInstant } from "@/shared/time/zoned-time";
import type { AppointmentDto } from "../api/appointments";
import { useUpdateAppointmentDetails } from "../hooks/use-appointments";
import { usePractitioners } from "../hooks/use-practitioners";

const fieldClass = "min-h-11 w-full min-w-0 rounded-lg border border-border bg-background px-3 py-2 text-base text-foreground focus-visible:outline-2 focus-visible:outline-ring";

function branchWallTime(instant: string, timeZone: string): string {
  return `${civilDateIn(instant, timeZone)}T${timeIn(instant, timeZone)}`;
}

function appointmentInstant(value: string, original: string, timeZone: string): string | null {
  if (value === branchWallTime(original, timeZone)) return original;
  const [date, time] = value.split("T");
  return date && time ? wallTimeToInstant(date, time, timeZone) : null;
}

export function EditAppointmentDetails({ appointment, initialSchedule, rowVersion, timeZone, onCancel, onSaved }: {
  appointment: AppointmentDto;
  initialSchedule?: Pick<AppointmentDto, "scheduledStartAt" | "scheduledEndAt">;
  rowVersion: number;
  timeZone: string;
  onCancel: () => void;
  onSaved: (appointment: AppointmentDto) => void;
}) {
  const [start, setStart] = useState(() => branchWallTime((initialSchedule ?? appointment).scheduledStartAt, timeZone));
  const [end, setEnd] = useState(() => branchWallTime((initialSchedule ?? appointment).scheduledEndAt, timeZone));
  const [practitionerId, setPractitionerId] = useState(appointment.practitionerMembershipId ?? "");
  const [reason, setReason] = useState(appointment.reason ?? "");
  const [validationError, setValidationError] = useState<string | null>(null);
  const mutation = useUpdateAppointmentDetails();
  const practitioners = usePractitioners(appointment.branchId);
  const options = (practitioners.data ?? []).map((practitioner) => ({
    value: practitioner.membershipId,
    label: practitioner.displayName,
  }));
  const originalId = appointment.practitionerMembershipId;
  if (originalId && !options.some((option) => option.value === originalId)) {
    options.unshift({ value: originalId, label: "Profesional asignado" });
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const scheduledStartAt = appointmentInstant(start, appointment.scheduledStartAt, timeZone);
    const scheduledEndAt = appointmentInstant(end, appointment.scheduledEndAt, timeZone);
    if (!scheduledStartAt || !scheduledEndAt || Date.parse(scheduledStartAt) >= Date.parse(scheduledEndAt)) {
      setValidationError("La fecha y hora de fin deben ser posteriores al inicio.");
      return;
    }
    setValidationError(null);
    mutation.mutate({ id: appointment.id, payload: {
      rowVersion,
      scheduledStartAt,
      scheduledEndAt,
      practitionerMembershipId: practitionerId || null,
      reason: reason.trim() || null,
    } }, { onSuccess: onSaved });
  }

  const message = validationError || mutation.error?.message;
  return (
    <form onSubmit={save} className="space-y-4 text-sm">
      <fieldset disabled={mutation.isPending} className="space-y-4">
        <legend className="mb-3 text-base font-semibold">Editar cita</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex min-w-0 flex-col gap-1.5 font-medium">
            Inicio
            <input type="datetime-local" required value={start} onChange={(event) => setStart(event.target.value)} className={fieldClass} />
          </label>
          <label className="flex min-w-0 flex-col gap-1.5 font-medium">
            Fin
            <input type="datetime-local" required value={end} onChange={(event) => setEnd(event.target.value)} className={fieldClass} />
          </label>
        </div>
        <Select id="edit-appointment-practitioner" label="Profesional asignado" value={practitionerId}
          onChange={(event) => setPractitionerId(event.target.value)}
          options={[{ value: "", label: "Por asignar" }, ...options]}
          disabled={!practitioners.isSuccess} />
        {practitioners.isError && (
          <p className="text-danger" role="alert">
            No se pudo cargar el directorio. <button type="button" className="underline" onClick={() => void practitioners.refetch()}>Reintentar</button>
          </p>
        )}
        <label className="flex flex-col gap-1.5 font-medium">
          Motivo
          <textarea value={reason} onChange={(event) => setReason(event.target.value)} rows={2} className={fieldClass} />
        </label>
      </fieldset>
      {message && <p className="text-danger" role="alert">{message}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" disabled={mutation.isPending} onClick={onCancel}>Volver al detalle</Button>
        <Button type="submit" loading={mutation.isPending}>Guardar cambios</Button>
      </div>
    </form>
  );
}
