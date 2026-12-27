"use client";

import { Icon } from "@app/ui/icons";
import { useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { patientListOptions } from "@/features/patient/api/query-options";
import { useAuthenticatedSession } from "@/infrastructure/auth/authenticated-session";
import { CreateAppointmentModal } from "@/modules/clinic/components";
import { ModuleNotInPlanNotice } from "@/shared/components/plan/ModuleNotInPlanNotice";
import { isModuleNotInPlanError } from "@/shared/plan/module-not-in-plan";
import { useAppointments } from "@/modules/clinic/hooks";
import { AppointmentVolume } from "./appointment-volume";
import { Button, EmptyState, Icons } from "@/shared/components/ui";
import { isModuleEnabled } from "@/shared/plan/plan-access";
import { userFirstName } from "@/shared/session/display-names";
import { useTimeZone, useTimeZoneResolver } from "@/shared/time/use-time-zone";
import { formatInZone, todayIn } from "@/shared/time/zoned-time";
import { greetingAt, summarizeToday, toTodayAgenda } from "@/features/dashboard/utils/today-agenda";
import { TodayAgendaList } from "./today-agenda-list";

type QuickAction = {
  label: string;
  icon: ReactNode;
  creates?: boolean;
  onClick: () => void;
};

export function DashboardPage() {
  const router = useRouter();
  const session = useAuthenticatedSession();
  const timeZone = useTimeZone();
  const timeZoneOf = useTimeZoneResolver();
  const [isAppointmentOpen, setIsAppointmentOpen] = useState(false);

  const now = new Date();
  const firstName = userFirstName(session);
  const greeting = greetingAt(now, timeZone);
  const today = todayIn(timeZone, now);
  const can = (permission: string) => session.permissions.includes(permission);
  const hasModule = (module: Parameters<typeof isModuleEnabled>[1]) => isModuleEnabled(session.plan, module);

  const appointmentsQuery = useAppointments({ date: today });
  // Solo interesa el total: una fila basta para leer la paginación.
  const activePatientsQuery = useQuery(patientListOptions({ status: "ACTIVE", page: 1, pageSize: 1 }));

  const rows = useMemo(
    () => toTodayAgenda(appointmentsQuery.data ?? [], timeZoneOf),
    [appointmentsQuery.data, timeZoneOf],
  );
  const summary = summarizeToday(rows);
  const showChart = appointmentsQuery.isSuccess && rows.length > 0;

  const actions: QuickAction[] = [
    ...(hasModule("agenda") && can("dentistry:appointments:create")
      ? [
          {
            label: "Nueva cita",
            icon: <Icon name="addDate" />,
            creates: true,
            onClick: () => setIsAppointmentOpen(true),
          },
        ]
      : []),
    ...(hasModule("patients") && can("dentistry:patients:create")
      ? [
          {
            label: "Nuevo paciente",
            icon: <Icon name="addUser" />,
            creates: true,
            onClick: () => router.push("/patients?create=true"),
          },
        ]
      : []),
    ...(hasModule("payments")
      ? [{ label: "Registrar pago", icon: <Icon name="pay" />, onClick: () => router.push("/register-payment") }]
      : []),
    ...(hasModule("agenda")
      ? [{ label: "Ver agenda", icon: Icons.agenda, onClick: () => router.push("/agenda") }]
      : []),
  ];

  const formattedDate = formatInZone(now, timeZone, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  return (
    <div className="workspace-dashboard @container">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-2">
        <div className="min-w-0">
          <h1 className="workspace-title">
            {greeting}
            {firstName && <span className="text-muted">, {firstName}</span>}
          </h1>
          <p className="mt-2 text-sm text-muted first-letter:uppercase">{formattedDate}</p>
        </div>
        {actions.length > 0 && <QuickActions actions={actions} />}
      </div>

      <div className="grid gap-[var(--panel-gap)] @3xl:grid-cols-[minmax(0,2.2fr)_minmax(14rem,1fr)]">
        {showChart && (
          <div className="workspace-panel flex flex-col justify-center">
            <AppointmentVolume rows={rows} />
          </div>
        )}
        <div
          className={`grid gap-[var(--panel-gap)] ${showChart ? "@xs:grid-cols-2 @3xl:grid-cols-1" : "col-span-full @xs:grid-cols-2"}`}
        >
          <button
            type="button"
            className="workspace-panel workspace-metric"
            onClick={() => router.push("/agenda")}
          >
            <span>Citas de hoy {Icons.calendar}</span>
            <span className="workspace-number">{appointmentsQuery.isSuccess ? summary.total : "—"}</span>
            {appointmentsQuery.isSuccess && (
              <span className="block text-xs text-muted">
                {summary.completed} completadas · {summary.inProgress} en sala o sillón
              </span>
            )}
          </button>
          <button
            type="button"
            className="workspace-panel workspace-metric"
            onClick={() => router.push("/patients")}
          >
            <span>Pacientes activos {Icons.users}</span>
            <span className="workspace-number">
              {activePatientsQuery.isSuccess ? activePatientsQuery.data.pagination.totalItems : "—"}
            </span>
            {activePatientsQuery.isError && <span className="text-xs text-muted">No se pudo cargar</span>}
          </button>
        </div>
      </div>

      <section aria-labelledby="dashboard-agenda-heading" className="workspace-panel">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 id="dashboard-agenda-heading">Agenda de hoy</h2>
          <button type="button" onClick={() => router.push("/agenda")} className="workspace-action">
            Ver agenda completa <Icon name="open" />
          </button>
        </div>
        <div>
          {appointmentsQuery.isPending ? (
            <p role="status" className="px-4 py-10 text-center text-sm text-[var(--muted)]">
              Cargando la agenda de hoy…
            </p>
          ) : isModuleNotInPlanError(appointmentsQuery.error) ? (
            <ModuleNotInPlanNotice />
          ) : appointmentsQuery.isError ? (
            <div role="alert" className="flex flex-col items-center gap-3 px-4 py-10 text-center text-sm">
              <p className="text-[var(--foreground)]">No se pudo cargar la agenda de hoy.</p>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  void appointmentsQuery.refetch();
                }}
              >
                Reintentar
              </Button>
            </div>
          ) : rows.length === 0 ? (
            <EmptyState
              icon={Icons.tooth}
              message="Sin citas programadas para hoy"
              description="El sillón está libre para nuevas reservas o urgencias"
              action={
                can("dentistry:appointments:create") ? (
                  <Button
                    variant="outline"
                    size="sm"
                    leftIcon={Icons.plus}
                    onClick={() => setIsAppointmentOpen(true)}
                  >
                    Agendar cita
                  </Button>
                ) : undefined
              }
              className="py-10"
            />
          ) : (
            <TodayAgendaList
              rows={rows}
              onOpen={(id) => router.push(`/agenda?citaId=${encodeURIComponent(id)}`)}
            />
          )}
        </div>
      </section>

      <CreateAppointmentModal
        open={isAppointmentOpen}
        onClose={() => setIsAppointmentOpen(false)}
        onSuccess={() => setIsAppointmentOpen(false)}
      />
    </div>
  );
}

function QuickActions({ actions }: { actions: readonly QuickAction[] }) {
  return (
    <div role="toolbar" aria-label="Acciones rápidas" className="flex flex-wrap items-center gap-2">
      {actions.map((action) => (
        <button
          key={action.label}
          type="button"
          onClick={action.onClick}
          aria-label={action.label}
          title={action.label}
          className="workspace-action"
          data-primary={action.creates && action === actions[0] ? true : undefined}
        >
          <span aria-hidden="true">{action.icon}</span>
          <span className={action === actions[0] ? "" : "sr-only @5xl:not-sr-only"}>{action.label}</span>
        </button>
      ))}
    </div>
  );
}
