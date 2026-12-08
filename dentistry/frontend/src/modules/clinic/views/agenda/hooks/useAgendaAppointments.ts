"use client";

import { useState, useMemo, useEffect } from "react";
import type { Appointment, AppointmentStatus } from "../model";
import {
  type AppointmentDto,
} from "@/modules/clinic/api/appointments";
import {
  useAppointments,
  usePractitioners,
  useUpdateAppointmentStatus,
  useCancelAppointment,
} from "@/modules/clinic/hooks";
import { useAuthenticatedSession } from "@/infrastructure/auth/authenticated-session";
import { resolveHourRange } from "../agenda-layout";
import { hourRangeStorageKey, parseHourRange, practitionerStorageKey, resolvePractitionerChoice, useStoredValue } from "../agenda-preferences";
import type { AppointmentProcedureTarget } from "@/features/clinical-encounter/components/appointment-procedure-flow";
import { useTimeZone, useTimeZoneResolver } from "@/shared/time/use-time-zone";
import { civilDateIn, minutesOfDayIn, timeIn, todayIn } from "@/shared/time/zoned-time";
import { addDaysIso, countActiveByDate, weekStartOf } from "../week";

const NO_APPOINTMENT_DTOS: AppointmentDto[] = [];

export const formatLocalPhone = (phone?: string | null): string => {
  if (!phone || phone === "-") return "";
  return phone.replace(/^\+?(?:591)?[\s-]*/, "").trim();
};

export function isPersonaAppointment(apt: Appointment): boolean {
  if (apt.patientType === "person") return true;
  if (apt.patientType === "patient") return false;
  if (apt.personName && !apt.patientName) return true;
  if (
    apt.notes &&
    (apt.notes.toLowerCase().includes("registro rápido de persona") ||
      apt.notes.toLowerCase().includes("registro rápido"))
  )
    return true;
  return false;
}

export function addDays(dateStr: string, n: number) {
  const d = new Date(dateStr + "T12:00:00");
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
}

export function timeToMinutes(t: string) {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}

export const statusMap: Record<string, AppointmentStatus> = {
  SCHEDULED: "programada",
  CONFIRMED: "confirmada",
  WAITING_ROOM: "en_sala",
  IN_PROGRESS: "en_curso",
  COMPLETED: "completada",
  NO_SHOW: "no_asistio",
  CANCELED: "cancelada",
};

export type QuickStatus = Exclude<AppointmentStatus, "cancelada">;

export const backendStatusMap: Record<
  QuickStatus,
  | "SCHEDULED"
  | "CONFIRMED"
  | "WAITING_ROOM"
  | "IN_PROGRESS"
  | "COMPLETED"
  | "NO_SHOW"
> = {
  programada: "SCHEDULED",
  confirmada: "CONFIRMED",
  en_sala: "WAITING_ROOM",
  en_curso: "IN_PROGRESS",
  completada: "COMPLETED",
  no_asistio: "NO_SHOW",
};

export const statusDotColors: Record<AppointmentStatus, string> = {
  programada: "bg-stone-400 dark:bg-stone-500",
  confirmada: "bg-emerald-600 dark:bg-emerald-400",
  en_sala: "bg-[var(--secondary)]",
  en_curso: "bg-amber-600 dark:bg-amber-400",
  completada: "bg-zinc-400",
  no_asistio: "bg-orange-500",
  cancelada: "bg-rose-500",
};

export function getTimelineDotColor(status: AppointmentStatus): string {
  switch (status) {
    case "confirmada":
    case "completada":
      return "bg-emerald-500";
    case "no_asistio":
    case "cancelada":
      return "bg-rose-500";
    case "programada":
    case "en_sala":
    case "en_curso":
    default:
      return "bg-amber-400";
  }
}

export function isAppointmentOverdue(
  apt: Appointment,
  nowDateStr: string,
  nowMinutes: number,
  /** Con la zona de la cita, "ahora" se mide en la hora de su sucursal. */
  now?: Date,
): boolean {
  if (now && apt.timeZone) {
    nowDateStr = todayIn(apt.timeZone, now);
    nowMinutes = minutesOfDayIn(now, apt.timeZone);
  }
  if (apt.status === "no_asistio") return true;
  if (apt.status !== "programada" && apt.status !== "confirmada") return false;
  if (apt.date < nowDateStr) return true;
  if (apt.date > nowDateStr) return false;

  const endMin = apt.endTime ? timeToMinutes(apt.endTime) : 0;
  const startMin = apt.startTime ? timeToMinutes(apt.startTime) : 0;
  const threshold = endMin > startMin ? endMin : startMin;
  return threshold <= nowMinutes;
}

/** Cita de la agenda → atención rápida; sin sucursal conocida no se puede registrar. */
export function toProcedureTarget(apt: Appointment): AppointmentProcedureTarget | null {
  if (!apt.branchId || !apt.patientId) return null;
  const patientName = apt.patientName || apt.personName;
  return {
    patientId: apt.patientId,
    appointmentId: apt.id,
    branchId: apt.branchId,
    patientName,
    label: [patientName, `${apt.startTime} – ${apt.endTime}`].filter(Boolean).join(" · "),
  };
}

/** DTO → modelo de la agenda; fecha y horas en la zona de la sucursal de la cita. */
export function mapDtoToAppointment(dto: AppointmentDto, timeZone: string): Appointment {
  const startTime = timeIn(dto.scheduledStartAt, timeZone);
  const endTime = timeIn(dto.scheduledEndAt, timeZone);

  return {
    id: dto.id,
    branchId: dto.branchId,
    timeZone,
    patientId: dto.patientId,
    patientName: dto.patientName,
    personName: dto.personName,
    patientPhone: dto.patientPhone || dto.personPhone,
    personPhone: dto.personPhone,
    // Las citas ya no llevan servicios (HAG-95): la etiqueta es el motivo.
    reasonLabel: dto.reason?.trim() || undefined,
    professionalId: dto.practitionerMembershipId || "",
    date: civilDateIn(dto.scheduledStartAt, timeZone),
    startTime,
    endTime,
    status: statusMap[dto.status] ?? "programada",
    notes: dto.notes ?? "",
    reason: dto.reason ?? undefined,
  };
}

export interface UseAgendaAppointmentsOptions {
  initialDate?: string;
  /** Profesional pedido por URL (`?practitioner=`); vale hasta que el usuario elija otro. */
  initialPractitionerMembershipId?: string;
}

export function useAgendaAppointments(options: UseAgendaAppointmentsOptions = {}) {
  // "Hoy" y la hora actual se leen en la zona de la organización.
  const timeZone = useTimeZone();
  const timeZoneOf = useTimeZoneResolver();
  // Reloj de la agenda: se actualiza cada minuto para recalcular las vencidas.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  const today = todayIn(timeZone, now);
  const [date, setDate] = useState(() => options.initialDate || todayIn(timeZone));
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [viewMode, setViewMode] = useState<"feed" | "grid">("feed");

  // Preferencias por usuario (localStorage): profesional filtrado y rango horario de la grilla.
  const session = useAuthenticatedSession();
  const userId = session.user.id;
  const branchId = session.context.activeBranch?.id ?? session.context.branchIds[0];
  const practitionersQuery = usePractitioners(branchId);
  const practitioners = practitionersQuery.data;
  const [storedPractitioner, storePractitioner] = useStoredValue(practitionerStorageKey(userId));
  const [storedRange, storeRange] = useStoredValue(hourRangeStorageKey(userId));
  const [requestedPractitioner, setRequestedPractitioner] = useState(options.initialPractitionerMembershipId ?? null);
  // "Todos" (undefined) salvo que el pedido por URL o el recordado sigan en la lista; mientras carga se conservan.
  const practitionerMembershipId = practitionersQuery.isError
    ? undefined
    : resolvePractitionerChoice(requestedPractitioner, storedPractitioner, practitioners?.map((p) => p.membershipId)) ?? undefined;
  const preferredRange = useMemo(() => parseHourRange(storedRange), [storedRange]);

  // TanStack Query: Consulta reactiva declarativa de citas por fecha
  const {
    data: appointmentsData,
    isLoading,
    isError,
    error,
    refetch,
  } = useAppointments({ date, practitionerMembershipId });

  // Mutaciones reactivas de TanStack Query
  const updateStatusMutation = useUpdateAppointmentStatus();
  const cancelAppointmentMutation = useCancelAppointment();

  // Mapeo declarativo de DTOs del servidor a modelos locales de vista
  const appointmentsList = useMemo(() => {
    if (!appointmentsData) return [];
    return appointmentsData.map((dto) => mapDtoToAppointment(dto, timeZoneOf(dto.branchId)));
  }, [appointmentsData, timeZoneOf]);

  // Citas de la semana visible, solo para marcar en la tira qué días tienen agenda.
  // La consulta depende de la semana (no del día): moverse dentro de ella no vuelve a pedirla.
  const weekStart = weekStartOf(date);
  const { data: weekData } = useAppointments({ startDate: weekStart, endDate: addDaysIso(weekStart, 6), practitionerMembershipId });
  const weekCounts = useMemo(
    () =>
      countActiveByDate(
        (weekData ?? []).map((dto) => mapDtoToAppointment(dto, timeZoneOf(dto.branchId))),
      ),
    [weekData, timeZoneOf],
  );

  // La grilla se amplía sola para que ninguna cita del día o de la semana mostrada quede fuera.
  const hourRange = useMemo(
    () => resolveHourRange(preferredRange, [...appointmentsList, ...(weekData ?? []).map((dto) => mapDtoToAppointment(dto, timeZoneOf(dto.branchId)))]),
    [preferredRange, appointmentsList, weekData, timeZoneOf],
  );

  const changeDate = (nextDate: string) => {
    setDate(nextDate);
  };

  const nowDateStr = today;
  const nowMinutes = minutesOfDayIn(now, timeZone);

  const dayAppts = useMemo(() => {
    const filtered = appointmentsList.filter((a) => {
      const matchStatus =
        statusFilter === "all"
          ? true
          : statusFilter === "activas"
            ? a.status === "en_sala" || a.status === "en_curso"
            : a.status === statusFilter;
      return matchStatus;
    });

    const upcoming: Appointment[] = [];
    const overdue: Appointment[] = [];

    for (const apt of filtered) {
      if (isAppointmentOverdue(apt, nowDateStr, nowMinutes, now)) {
        overdue.push(apt);
      } else {
        upcoming.push(apt);
      }
    }

    const sortByTime = (a: Appointment, b: Appointment) =>
      timeToMinutes(a.startTime) - timeToMinutes(b.startTime);

    upcoming.sort(sortByTime);
    overdue.sort(sortByTime);

    return [...upcoming, ...overdue];
  }, [appointmentsList, statusFilter, nowDateStr, nowMinutes, now]);

  // Estado de expansión de tarjeta en Feed (por defecto la primera cita de dayAppts)
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Cuando cambia la lista del día se conserva la tarjeta abierta si sigue en
  // la lista; si no, se abre la primera. Se ajusta durante el render para no
  // pintar un fotograma con la tarjeta equivocada.
  const [expansionSource, setExpansionSource] = useState<{
    date: string;
    dayAppts: Appointment[];
  } | null>(null);
  if (
    expansionSource === null ||
    expansionSource.date !== date ||
    expansionSource.dayAppts !== dayAppts
  ) {
    setExpansionSource({ date, dayAppts });
    const nextExpandedId =
      dayAppts.length === 0
        ? null
        : expandedId && dayAppts.some((a) => a.id === expandedId)
          ? expandedId
          : dayAppts[0].id;
    if (nextExpandedId !== expandedId) setExpandedId(nextExpandedId);
  }

  const handleToggleExpand = (aptId: string) => {
    setExpandedId((prev) => (prev === aptId ? null : aptId));
  };

  const handleRefreshAppointments = async () => {
    // Recargar citas por fecha: fetchAppointments({ date }) mediante TanStack Query refetch
    await refetch();
  };

  const handleQuickStatusChange = async (
    aptId: string,
    newStatus: QuickStatus,
    onCompleted?: (apt: Appointment) => void,
  ) => {
    const apt = appointmentsList.find((a) => a.id === aptId);
    if (!apt) return;

    try {
      await updateStatusMutation.mutateAsync({
        id: aptId,
        payload: {
          status: backendStatusMap[newStatus],
          notes: apt.notes,
        },
      });
    } catch (err) {
      console.error("Error al actualizar estado de la cita:", err);
    }

    if (newStatus === "completada" && onCompleted) {
      onCompleted({ ...apt, status: "completada" });
    }
  };

  // Contadores para chips y métricas
  const totalCount = appointmentsList.length;
  const waitingOrChair = appointmentsList.filter(
    (a) => a.status === "en_sala" || a.status === "en_curso",
  ).length;
  const confirmedCount = appointmentsList.filter(
    (a) => a.status === "confirmada",
  ).length;
  const noShowCount = appointmentsList.filter(
    (a) => a.status === "no_asistio",
  ).length;

  return {
    date,
    setDate,
    changeDate,
    viewMode,
    setViewMode,
    statusFilter,
    setStatusFilter,
    appointmentsList,
    /** Citas del día tal como llegan de la API (la hoja de detalle las usa como dato inicial). */
    appointmentDtos: appointmentsData ?? NO_APPOINTMENT_DTOS,
    weekCounts,
    hourRange,
    /** Controles de la cabecera: profesional (null = Todos) y rango horario preferido. */
    toolbar: {
      practitioners: practitioners ?? [],
      practitionerId: practitionerMembershipId ?? null,
      onPractitionerChange: (id: string | null) => {
        setRequestedPractitioner(null);
        storePractitioner(id);
      },
      preferredRange,
      onRangeChange: (range: { startHour: number; endHour: number }) => storeRange(JSON.stringify(range)),
      effectiveRange: hourRange,
    },
    dayAppts,
    expandedId,
    setExpandedId,
    handleToggleExpand,
    isLoading,
    isError,
    error,
    refetch,
    handleRefreshAppointments,
    handleQuickStatusChange,
    updateStatusMutation,
    cancelAppointmentMutation,
    nowDateStr,
    nowMinutes,
    now,
    today,
    counters: {
      totalCount,
      waitingOrChair,
      confirmedCount,
      noShowCount,
    },
  };
}
