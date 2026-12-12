"use client";

import { Fragment } from "react";
import { ModuleNotInPlanNotice } from "@/shared/components/plan/ModuleNotInPlanNotice";
import { type Appointment, DEFAULT_APPOINTMENT_LABEL, statusLabels } from "./model";
import { EmptyState, Button } from "@/shared/components/ui";
import { AgendaAppointmentCard } from "./AgendaAppointmentCard";
import { appointmentSpan, assignLanes, gridHeightPx, HOUR_ROW_PX, hourLabels, offsetPx, type HourRange } from "./agenda-layout";
import { usePractitionerLookup } from "@/modules/clinic/hooks";
import {
  isAppointmentOverdue,
  getTimelineDotColor,
  statusDotColors,
  type QuickStatus,
} from "./hooks/useAgendaAppointments";

interface AgendaTimelineProps {
  viewMode: "feed" | "grid";
  /** Horas visibles de la grilla (ya ampliadas para incluir todas las citas). */
  hourRange: HourRange;
  isLoading: boolean;
  isError: boolean;
  /** El plan no incluye la agenda: se avisa sin ofrecer reintento. */
  isNotInPlan?: boolean;
  onRetry: () => void;
  dayAppts: Appointment[];
  expandedId: string | null;
  onToggleExpand: (aptId: string) => void;
  nowDateStr: string;
  nowMinutes: number;
  /** Instante actual; con él, cada cita se evalúa en la zona de su sucursal. */
  now?: Date;
  onOpenCreateModal: () => void;
  onOpenDetail: (aptId: string) => void;
  onOpenWhatsApp: (apt: Appointment) => void;
  onStatusChange: (aptId: string, newStatus: QuickStatus) => void;
  onRegisterProcedure: (apt: Appointment) => void;
}

export function AgendaTimeline({
  viewMode,
  hourRange,
  isLoading,
  isError,
  isNotInPlan = false,
  onRetry,
  dayAppts,
  expandedId,
  onToggleExpand,
  nowDateStr,
  nowMinutes,
  now,
  onOpenCreateModal,
  onOpenDetail,
  onOpenWhatsApp,
  onStatusChange,
  onRegisterProcedure,
}: AgendaTimelineProps) {
  const doctorOf = usePractitionerLookup();
  const hours = hourLabels(hourRange);
  const lanes = assignLanes(dayAppts);
  const maxLanes = Math.max(1, ...Array.from(lanes.values(), ({ lanes }) => lanes));
  // Sin el módulo en el plan no hay citas que mostrar ni nada que reintentar.
  if (isNotInPlan) return <ModuleNotInPlanNotice />;
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {/* ── ESTADO DE ERROR DECLARATIVO ── */}
      {isError && (
        <div
          role="alert"
          className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-700 dark:text-rose-400 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs"
        >
          <div className="flex items-center gap-2.5">
            <span className="text-base shrink-0">⚠️</span>
            <span>
              No pudimos conectar con el servidor para obtener las citas. Inténtalo nuevamente.
            </span>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onRetry}
            className="shrink-0 rounded-xl border-rose-500/30 text-rose-700 dark:text-rose-300 hover:bg-rose-500/15"
          >
            Reintentar
          </Button>
        </div>
      )}

      {viewMode === "feed" ? (
        <div className="flex min-w-0 flex-col gap-3">
          {isLoading ? (
            <div className="flex flex-col gap-3 p-4">
              <div className="p-6 text-center text-xs font-mono text-[var(--muted)] animate-pulse bg-[var(--surface)] border border-[var(--border)] rounded-2xl flex flex-col items-center justify-center gap-2">
                <div className="w-5 h-5 border-2 border-[var(--primary)] border-t-transparent rounded-full animate-spin" />
                <span>Cargando agenda de citas...</span>
              </div>
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="flex gap-3 sm:gap-4 items-stretch opacity-60 animate-pulse"
                >
                  <div className="w-12 sm:w-14 flex flex-col items-center pt-3.5 shrink-0">
                    <div className="h-4 w-10 bg-[var(--border)] rounded" />
                    <div className="w-2.5 h-2.5 rounded-full bg-[var(--border)] mt-2" />
                    <div className="w-px flex-1 bg-[var(--border)] my-1.5" />
                  </div>
                  <div className="flex-1 min-w-0 rounded-2xl border border-[var(--border)] bg-[var(--surface-elevated)] p-4 flex flex-col gap-2.5">
                    <div className="h-4 w-1/3 bg-[var(--border)] rounded" />
                    <div className="h-3 w-1/2 bg-[var(--border)]/60 rounded" />
                  </div>
                </div>
              ))}
            </div>
          ) : dayAppts.length === 0 ? (
            <EmptyState
              icon={<span className="text-2xl">🦷</span>}
              message="No hay citas en este horario o filtro"
              description="El sillón está libre para nuevas reservas o urgencias"
              action={
                <Button
                  variant="primary"
                  size="sm"
                  onClick={onOpenCreateModal}
                  className="rounded-xl shadow-xs"
                >
                  + Agendar Cita
                </Button>
              }
              className="w-full justify-center rounded-2xl border border-[var(--border)] bg-[var(--surface)] py-10"
            />
          ) : (
            dayAppts.map((apt, index) => {
              const isOverdue = isAppointmentOverdue(
                apt,
                nowDateStr,
                nowMinutes,
                now,
              );
              const showOverdueDivider =
                isOverdue &&
                index > 0 &&
                !isAppointmentOverdue(
                  dayAppts[index - 1],
                  nowDateStr,
                  nowMinutes,
                  now,
                );

              return (
                <Fragment key={apt.id}>
                  {showOverdueDivider && (
                    <hr className="my-1 border-rose-500/20" data-testid="overdue-appointments-divider" />
                  )}

                  <div className="flex gap-3 sm:gap-4 items-stretch">
                    {/* 1) Columna Izquierda — Riel de Timeline */}
                    <div className="w-12 sm:w-14 flex flex-col items-center pt-3.5 shrink-0">
                      <span
                        className={`font-mono text-xs sm:text-sm font-bold ${
                          isOverdue
                            ? "text-rose-500/80 dark:text-rose-400/80 line-through decoration-rose-500/50"
                            : "text-[var(--foreground)]"
                        }`}
                      >
                        {apt.startTime}
                      </span>
                      <span
                        className={`mt-2 w-2.5 h-2.5 rounded-full shrink-0 ${
                          isOverdue
                            ? "bg-rose-500 ring-3 ring-rose-500/20"
                            : getTimelineDotColor(apt.status)
                        }`}
                      />
                      <span
                        className={
                          isOverdue
                            ? "w-px flex-1 border-l border-dashed border-rose-500/30 my-1.5"
                            : "w-px flex-1 bg-[var(--border)] my-1.5"
                        }
                      />
                    </div>

                    {/* 2) Columna Derecha — Tarjeta Desplegable */}
                    <AgendaAppointmentCard
                      appointment={apt}
                      isExpanded={expandedId === apt.id}
                      onToggleExpand={() => onToggleExpand(apt.id)}
                      onOpenDetail={() => onOpenDetail(apt.id)}
                      onOpenWhatsApp={() => onOpenWhatsApp(apt)}
                      onStatusChange={(status) => onStatusChange(apt.id, status)}
                      onRegisterProcedure={() => onRegisterProcedure(apt)}
                      nowDateStr={nowDateStr}
                      nowMinutes={nowMinutes}
                      now={now}
                    />
                  </div>
                </Fragment>
              );
            })
          )}
        </div>
      ) : (
        /* Las horas quedan a la vista al deslizar los carriles. */
        <div className="flex min-w-0 rounded-2xl border border-border bg-surface p-2 pt-4 sm:p-4">
          <div className="w-12 shrink-0 sm:w-16">
            {hours.map((h) => (
              <div key={h} className="font-mono text-[11px] text-muted -translate-y-2" style={{ height: HOUR_ROW_PX }}>
                {h}
              </div>
            ))}
          </div>
          <div
            role="region"
            aria-label="Grilla horaria de citas"
            tabIndex={0}
            className="min-w-0 flex-1 overflow-x-auto overscroll-x-contain rounded-xl bg-background focus-visible:ring-2 focus-visible:ring-ring"
          >
            <div
              className="relative"
              style={{ minWidth: `${maxLanes * 14}rem`, height: gridHeightPx(hourRange, dayAppts) }}
            >
              {/* Horas */}
              {hours.map((_, i) => (
                <div
                  key={i}
                  className="absolute left-0 right-0 border-t border-[var(--border)]"
                  style={{ top: i * HOUR_ROW_PX }}
                />
              ))}

              {/* Citas en grilla */}
              {dayAppts.map((apt) => {
                const span = appointmentSpan(apt);
                const top = offsetPx(span.start, hourRange);
                const height = ((span.end - span.start) / 60) * HOUR_ROW_PX - 4;
                const { lane, lanes: laneCount } = lanes.get(apt.id) ?? { lane: 0, lanes: 1 };
                const doctor = doctorOf(apt.professionalId);
                const isOverdue = isAppointmentOverdue(apt, nowDateStr, nowMinutes, now);
                const patientName = apt.patientName || apt.personName || "Paciente sin nombre";

                return (
                  <button
                    key={apt.id}
                    type="button"
                    onClick={() => onOpenDetail(apt.id)}
                    style={{
                      top,
                      height,
                      left: `calc(${(lane / laneCount) * 100}% + 0.25rem)`,
                      width: `calc(${100 / laneCount}% - 0.5rem)`,
                    }}
                    className={`absolute rounded-lg px-2.5 text-left cursor-pointer border shadow-2xs focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring hover:border-primary transition-colors ${isOverdue
                      ? "border-dashed border-rose-500/35 bg-rose-500/[0.03]"
                      : "border-border bg-surface-elevated"
                    }`}
                  >
                    <span className={`absolute inset-y-1 left-0 w-1 rounded-r ${isOverdue ? "bg-rose-500" : statusDotColors[apt.status]}`} />
                    <span className="flex items-center gap-1.5">
                      <span className="truncate font-display text-xs font-bold">{patientName}</span>
                      <span className="ml-auto shrink-0 font-mono text-[11px] text-muted">{apt.startTime} – {apt.endTime}</span>
                    </span>
                    <span className="flex items-center gap-1 text-[11px] text-muted">
                      <span className="truncate">{apt.reasonLabel || DEFAULT_APPOINTMENT_LABEL}</span>
                      <span aria-hidden="true">·</span>
                      <span className="truncate">{doctor?.name || "Por asignar"}</span>
                    </span>
                    <span className="sr-only">{isOverdue ? "Cita vencida" : statusLabels[apt.status]}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
