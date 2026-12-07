"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useAuthenticatedSession } from "@/infrastructure/auth/authenticated-session";
import { CreateAppointmentModal } from "@/modules/clinic/components";
import type { AppointmentDto } from "@/modules/clinic/api/appointments";
import { CreatePatientDialog } from "@/features/patient/components/create-patient-dialog";
import { patientQueryKeys, patientQuotaOptions } from "@/features/patient/api/query-options";
import type { PatientDto } from "@/features/patient/types/patient";
import type { PatientPrefill } from "@/features/patient/types/patient-form";
import { isPatientLimitReached, PATIENT_LIMIT_MESSAGE } from "@/features/patient/utils/patient-quota";
import { useToasts } from "@/features/clinical-encounter/hooks/use-toasts";
import { ToastStack } from "@/features/clinical-encounter/components/clinical-encounter-toast-stack";
import { Icons, ResponsiveModal } from "@/shared/components/ui";
import { isModuleEnabled } from "@/shared/plan/plan-access";
import { useTimeZoneResolver } from "@/shared/time/use-time-zone";
import { formatInZone } from "@/shared/time/zoned-time";

export type { PatientPrefill } from "@/features/patient/types/patient-form";

/** Datos con los que se abre "Agendar Nueva Cita"; lo que falte queda como en el alta normal. */
export type AppointmentPrefill = {
  patientId?: string;
  /** Nombre del paciente para mostrarlo aunque no esté en la primera página del buscador. */
  patientLabel?: string;
  /** Fecha civil "YYYY-MM-DD" en la zona de la sucursal activa. */
  date?: string;
  /** Hora de inicio "HH:mm" en la zona de la sucursal activa. */
  time?: string;
  durationMinutes?: number;
  reason?: string;
  practitionerMembershipId?: string;
};

export type GlobalModals = {
  /** Abre el alta de cita en la sucursal activa. false si el plan o los permisos no lo permiten. */
  openCreateAppointment: (prefill?: AppointmentPrefill) => boolean;
  /** Abre el alta de paciente. false si el plan o los permisos no lo permiten. */
  openCreatePatient: (prefill?: PatientPrefill) => boolean;
  close: () => void;
  /** Aviso "Cita agendada para …" e invalidaciones, para citas creadas fuera del modal (paleta de comandos). */
  notifyAppointmentCreated: (appointment: AppointmentDto) => void;
};

type ActiveModal =
  | { kind: "appointment"; prefill: AppointmentPrefill; sequence: number }
  | { kind: "patient"; prefill: PatientPrefill; sequence: number };

const GlobalModalsContext = createContext<GlobalModals | null>(null);

/** Acceso a los modales globales de alta desde cualquier pantalla de la plataforma. */
export function useGlobalModals(): GlobalModals {
  const context = useContext(GlobalModalsContext);
  if (!context) throw new Error("Falta GlobalModalHost en el layout de la plataforma.");
  return context;
}

/**
 * Monta una sola vez (en el layout de la plataforma) los modales de alta de cita
 * y de paciente para abrirlos con datos desde cualquier pantalla. Es aditivo: las
 * pantallas que ya tienen su propio modal lo siguen usando, y este solo se monta
 * mientras está abierto.
 */
export function GlobalModalHost({ children }: { children: ReactNode }) {
  const session = useAuthenticatedSession();
  const queryClient = useQueryClient();
  const router = useRouter();
  const timeZoneOf = useTimeZoneResolver();
  const { toasts, pushToast, dismissToast } = useToasts();
  const [active, setActive] = useState<ActiveModal | null>(null);

  const branchId = session.context.branchIds[0];
  const canCreateAppointment =
    isModuleEnabled(session.plan, "agenda") && session.permissions.includes("dentistry:appointments:create");
  const canCreatePatient =
    isModuleEnabled(session.plan, "patients") && session.permissions.includes("dentistry:patients:create");

  const close = useCallback(() => setActive(null), []);
  const openCreateAppointment = useCallback(
    (prefill: AppointmentPrefill = {}) => {
      if (!canCreateAppointment) return false;
      setActive((current) => ({ kind: "appointment", prefill, sequence: (current?.sequence ?? 0) + 1 }));
      return true;
    },
    [canCreateAppointment],
  );
  const openCreatePatient = useCallback(
    (prefill: PatientPrefill = {}) => {
      if (!canCreatePatient) return false;
      setActive((current) => ({ kind: "patient", prefill, sequence: (current?.sequence ?? 0) + 1 }));
      return true;
    },
    [canCreatePatient],
  );

  // El cupo solo se consulta con el alta de paciente abierta.
  const quotaQuery = useQuery({ ...patientQuotaOptions(), enabled: active?.kind === "patient" });
  const patientLimitReached = isPatientLimitReached(quotaQuery.data);

  const handleAppointmentCreated = useCallback((appointment: AppointmentDto) => {
    // useCreateAppointment ya invalida ["appointments"] (agenda, agenda de hoy y citas del
    // paciente); el registro rápido de persona crea un paciente, así que también se
    // invalidan los pacientes.
    void queryClient.invalidateQueries({ queryKey: patientQueryKeys.all });
    const when = formatInZone(appointment.scheduledStartAt, timeZoneOf(appointment.branchId), {
      weekday: "long",
      day: "numeric",
      month: "long",
      hour: "2-digit",
      minute: "2-digit",
    });
    pushToast(when ? `Cita agendada para el ${when}.` : "Cita agendada.");
  }, [queryClient, timeZoneOf, pushToast]);
  const value = useMemo(
    () => ({ openCreateAppointment, openCreatePatient, close, notifyAppointmentCreated: handleAppointmentCreated }),
    [openCreateAppointment, openCreatePatient, close, handleAppointmentCreated],
  );

  function handlePatientCreated(patient: PatientDto) {
    // useCreatePatient ya invalida ["patients"] (listas, detalle y cupo).
    pushToast(`${patient.fullName} se registró correctamente.`);
    router.push(`/patients/${encodeURIComponent(patient.id)}`);
  }

  return (
    <GlobalModalsContext.Provider value={value}>
      {children}
      {active?.kind === "appointment" && (
        <CreateAppointmentModal
          key={active.sequence}
          open
          branchId={branchId}
          initialPatientId={active.prefill.patientId}
          initialPatient={
            active.prefill.patientId && active.prefill.patientLabel
              ? { id: active.prefill.patientId, label: active.prefill.patientLabel }
              : undefined
          }
          initialDate={active.prefill.date}
          initialTime={active.prefill.time}
          initialDurationMinutes={active.prefill.durationMinutes}
          initialReason={active.prefill.reason}
          practitionerMembershipId={active.prefill.practitionerMembershipId}
          onClose={close}
          onSuccess={handleAppointmentCreated}
        />
      )}
      {active?.kind === "patient" &&
        (patientLimitReached ? (
          <ResponsiveModal open onClose={close} title="Límite de pacientes alcanzado" icon={Icons.users} breakpoint={768} snapPoint="auto" maxWidth="max-w-md">
            <p role="alert" className="text-sm text-foreground">{PATIENT_LIMIT_MESSAGE}</p>
          </ResponsiveModal>
        ) : (
          <CreatePatientDialog
            key={active.sequence}
            initialValues={active.prefill}
            onClose={close}
            onCreated={handlePatientCreated}
          />
        ))}
      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </GlobalModalsContext.Provider>
  );
}
