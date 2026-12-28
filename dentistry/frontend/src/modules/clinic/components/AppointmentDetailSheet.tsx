"use client";

import { Icon } from "@app/ui/icons";
import { useState, useEffect, useRef } from "react";
import { statusChangeErrorMessage } from "@/modules/clinic/utils/status-change-error";
import { BottomSheet } from "@/shared/components/ui";
import { Icons } from "@/shared/components/ui/Icons";
import {
  fetchAppointmentById,
  updateAppointmentStatus,
  cancelAppointment,
  MANAGE_APPOINTMENTS_PERMISSION,
  AppointmentDto,
} from "@/modules/clinic/api/appointments";
import { useAppointmentDetail, usePractitionerLookup } from "@/modules/clinic/hooks";
import { fetchPatientById } from "@/features/patient/services/patient.service";
import { useAuthenticatedSession } from "@/infrastructure/auth/authenticated-session";
import { normalizePhoneNumber } from "@/shared/utils/whatsapp-generator";
import { useTimeZoneResolver } from "@/shared/time/use-time-zone";
import { AppointmentEncounterActions } from "@/features/clinical-encounter/components/appointment-encounter-actions";
import type { AppointmentProcedureTarget } from "@/features/clinical-encounter/components/appointment-procedure-flow";
import { EditAppointmentDetails } from "./EditAppointmentDetails";

interface AppointmentDetailSheetProps {
  open: boolean;
  citaId: string | null;
  /** Cita ya cargada (p.ej. desde la agenda) para mostrarla mientras llega la versión actual. */
  initialAppointment?: AppointmentDto | null;
  onClose: () => void;
  onStatusUpdated?: (citaId: string, newStatus: string) => void;
  onOpenPayment?: (citaId: string, patientId?: string, amount?: number) => void;
  onOpenWhatsApp?: (patientName: string, patientPhone: string, appointmentLabel: string, dateStr: string, timeStr: string) => void;
  onRegisterProcedure?: (target: AppointmentProcedureTarget) => void;
}

const statusLabels: Record<string, string> = {
  SCHEDULED: "Programada",
  CONFIRMED: "Confirmada",
  WAITING_ROOM: "En sala de espera",
  IN_PROGRESS: "En curso (Sillón)",
  COMPLETED: "Completada",
  NO_SHOW: "No asistió",
  CANCELED: "Cancelada",
};

const statusStyles: Record<string, string> = {
  SCHEDULED: "bg-stone-500/10 text-stone-700 dark:text-stone-300 border-stone-500/20",
  CONFIRMED: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20",
  WAITING_ROOM: "bg-purple-500/10 text-purple-700 dark:text-purple-300 border-purple-500/20",
  IN_PROGRESS: "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/20",
  COMPLETED: "bg-zinc-500/10 text-zinc-700 dark:text-zinc-300 border-zinc-500/20",
  NO_SHOW: "bg-orange-500/10 text-orange-700 dark:text-orange-300 border-orange-500/20",
  CANCELED: "bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/20",
};

export function AppointmentDetailSheet({
  open,
  citaId,
  initialAppointment,
  onClose,
  onStatusUpdated,
  onOpenPayment,
  onOpenWhatsApp,
  onRegisterProcedure,
}: AppointmentDetailSheetProps) {
  const [appointment, setAppointment] = useState<AppointmentDto | null>(
    initialAppointment || null,
  );
  const [patientDetails, setPatientDetails] = useState<{
    name: string;
    phone: string | null;
    email: string | null;
    documentNumber: string | null;
    notes: string | null;
  } | null>(() => {
    if (initialAppointment) {
      const initName =
        initialAppointment.patientName ||
        initialAppointment.personName ||
        null;
      const initPhone =
        initialAppointment.patientPhone ||
        initialAppointment.personPhone ||
        null;
      if (initName) {
        return {
          name: initName,
          phone: initPhone,
          email: null,
          documentNumber: null,
          notes: null,
        };
      }
    }
    return null;
  });
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // TanStack Query hook
  const { refetch: refetchAppointment } =
    useAppointmentDetail(open && citaId ? citaId : "");

  // Kebab menu state (3 vertical dots)
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [editingAppointment, setEditingAppointment] = useState<AppointmentDto | null>(null);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  // Error del último cambio de estado; se muestra en línea, no en un diálogo del navegador.
  const [statusError, setStatusError] = useState<string | null>(null);
  const [showCancelPrompt, setShowCancelPrompt] = useState(false);
  const [cancelReasonInput, setCancelReasonInput] = useState("");
  const menuRef = useRef<HTMLDivElement>(null);

  // Close kebab menu on outside click
  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setIsMenuOpen(false);
      }
    }
    if (isMenuOpen) {
      document.addEventListener("mousedown", handleOutsideClick);
    }
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
    };
  }, [isMenuOpen]);

  // Al abrir, cerrar o cambiar de cita se reinicia el estado durante el render
  // (no en el efecto), para no pintar un fotograma con la cita anterior.
  const loadKey = open && citaId ? citaId : null;
  const [loadSource, setLoadSource] = useState<{
    key: string | null;
    initialAppointment: AppointmentDetailSheetProps["initialAppointment"];
  } | undefined>(undefined);
  if (
    loadSource === undefined ||
    loadSource.key !== loadKey ||
    loadSource.initialAppointment !== initialAppointment
  ) {
    setLoadSource({ key: loadKey, initialAppointment });
    setStatusError(null);
    if (loadSource?.key !== loadKey) setEditingAppointment(null);
    if (loadKey === null) {
      setAppointment(null);
      setPatientDetails(null);
      setIsMenuOpen(false);
      setShowCancelPrompt(false);
      setErrorMessage(null);
    } else {
      setIsLoading(!initialAppointment);
      setErrorMessage(null);
      // Si viene initialAppointment, se muestran sus datos de inmediato.
      if (initialAppointment) {
        setAppointment(initialAppointment);
        const initName =
          initialAppointment.patientName || initialAppointment.personName;
        const initPhone =
          initialAppointment.patientPhone || initialAppointment.personPhone;
        if (initName) {
          setPatientDetails({
            name: initName,
            phone: initPhone || null,
            email: null,
            documentNumber: null,
            notes: null,
          });
        }
      }
    }
  }

  // Cargar la cita y el paciente desde la API sí es sincronizar con un sistema
  // externo: queda en el efecto.
  useEffect(() => {
    if (!open || !citaId) return;

    let isMounted = true;

    // 1. Fetch real appointment from API
    fetchAppointmentById(citaId)
      .then(async (apt) => {
        if (!isMounted) return;
        setAppointment(apt);

        const realName =
          apt.patientName || apt.personName || undefined;
        const realPhone =
          apt.patientPhone || apt.personPhone || null;

        if (realName) {
          setPatientDetails((prev) => ({
            name: realName,
            phone: realPhone,
            email: prev?.email || null,
            documentNumber: prev?.documentNumber || null,
            notes: prev?.notes || null,
          }));
        }

        // 2. Fetch real patient from API if patientId is present
        if (apt.patientId) {
          try {
            const pat = await fetchPatientById(apt.patientId);
            if (isMounted) {
              setPatientDetails({
                name: pat.fullName || realName || `Paciente`,
                phone: pat.phone || realPhone,
                email: pat.email,
                documentNumber: pat.documentNumber,
                notes: pat.notes,
              });
            }
          } catch {
            if (isMounted && !realName) {
              setPatientDetails({
                name: `Paciente #${apt.patientId.slice(0, 8)}`,
                phone: realPhone,
                email: null,
                documentNumber: null,
                notes: null,
              });
            }
          }
        }

      })
      .catch((err) => {
        if (isMounted) {
          setErrorMessage(err instanceof Error ? err.message : "Error al cargar la cita.");
        }
      })
      .finally(() => {
        if (isMounted) setIsLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [open, citaId, initialAppointment]);

  const timeZoneOf = useTimeZoneResolver();
  const practitionerOf = usePractitionerLookup();
  const { context: { activeBranch }, permissions } = useAuthenticatedSession();

  if (!open) return null;

  const practitioner = practitionerOf(appointment?.practitionerMembershipId);
  const branchName = activeBranch && activeBranch.id === appointment?.branchId
    ? activeBranch.name?.trim()
    : null;

  // Fechas en la zona de la sucursal de la cita.
  const timeZone = timeZoneOf(appointment?.branchId);
  const startDate = appointment ? new Date(appointment.scheduledStartAt) : null;
  const endDate = appointment ? new Date(appointment.scheduledEndAt) : null;

  const dateFormatted = startDate && !Number.isNaN(startDate.getTime())
    ? startDate.toLocaleDateString("es-BO", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone,
      })
    : "Fecha no disponible";

  const startTimeStr = startDate && !Number.isNaN(startDate.getTime())
    ? startDate.toLocaleTimeString("es-BO", { hour: "2-digit", minute: "2-digit", timeZone })
    : "--:--";

  const endTimeStr = endDate && !Number.isNaN(endDate.getTime())
    ? endDate.toLocaleTimeString("es-BO", { hour: "2-digit", minute: "2-digit", timeZone })
    : "--:--";

  const durationMinutes = startDate && endDate
    ? Math.max(Math.round((endDate.getTime() - startDate.getTime()) / 60000), 15)
    : 30;

  // Las citas no llevan catálogo de servicios (HAG-95): se muestra el motivo registrado.
  const appointmentLabel = appointment?.reason?.trim() || "Consulta / Evaluación general";

  // Kebab menu actions (modificaciones de estado)
  const handleMutateStatus = async (targetStatus: AppointmentDto["status"]) => {
    if (!citaId || !appointment) return;
    setIsUpdatingStatus(true);
    setStatusError(null);
    setIsMenuOpen(false);

    try {
      if (targetStatus === "CANCELED") {
        await cancelAppointment(citaId, {
          reason: cancelReasonInput.trim() || "Cancelación solicitada por el usuario",
        });
      } else {
        await updateAppointmentStatus(citaId, {
          status: targetStatus,
          notes: appointment.notes ?? undefined,
        });
      }
      setAppointment((prev) => (prev ? { ...prev, status: targetStatus } : null));
      onStatusUpdated?.(citaId, targetStatus);
      setShowCancelPrompt(false);
      setCancelReasonInput("");
    } catch (err) {
      setStatusError(statusChangeErrorMessage(err));
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const handleTriggerPayment = () => {
    setIsMenuOpen(false);
    if (!citaId || !appointment) return;
    onOpenPayment?.(citaId, appointment.patientId);
  };

  const handleTriggerWhatsApp = () => {
    setIsMenuOpen(false);
    if (!appointment) return;
    const patName = patientDetails?.name || "Paciente";
    const patPhone = patientDetails?.phone || "";
    onOpenWhatsApp?.(patName, patPhone, appointmentLabel, dateFormatted, startTimeStr);
  };

  const currentStatus = appointment?.status ?? "SCHEDULED";
  const canEdit = appointment?.id === citaId && appointment?.rowVersion !== undefined && !errorMessage &&
    permissions.includes(MANAGE_APPOINTMENTS_PERMISSION) &&
    ["SCHEDULED", "CONFIRMED", "WAITING_ROOM"].includes(currentStatus);
  const isEditing = canEdit && editingAppointment?.id === citaId;

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Detalle de Cita"
      subtitle={`${dateFormatted} · ${startTimeStr} – ${endTimeStr}`}
      snapPoint="auto"
      maxWidth="max-w-xl"
      headerAction={
        <div className="relative flex items-center gap-2" ref={menuRef}>
          {/* Badge de estado actual */}
          <span
            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${
              statusStyles[currentStatus] ?? "bg-stone-500/10 text-stone-700 border-stone-500/20"
            }`}
          >
            {statusLabels[currentStatus] ?? currentStatus}
          </span>

          {/* Menú de 3 puntos verticales (Kebab Menu) */}
          {!isEditing && <button
            type="button"
            onClick={() => setIsMenuOpen((prev) => !prev)}
            disabled={isUpdatingStatus || isLoading}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--muted)] hover:text-[var(--foreground)] hover:bg-[var(--surface-subtle)] border border-[var(--border)] active:scale-95 transition-all cursor-pointer"
            title="Opciones y cambios de estado"
            aria-label="Opciones y cambios de estado"
          >
            <Icon name="more" />
          </button>}

          {/* Dropdown Kebab Menu */}
          {isMenuOpen && (
            <div className="absolute right-0 top-full mt-1.5 w-60 bg-[var(--surface-elevated)] border border-[var(--border)] rounded-xl shadow-xl py-1.5 z-50 text-xs flex flex-col gap-0.5 animate-in fade-in-50 zoom-in-95">
              <div className="px-3 py-1.5 text-[10px] uppercase tracking-wider text-[var(--muted)] border-b border-[var(--border)]">
                Acciones de Cita
              </div>

              {/* Opciones de Estado */}
              {currentStatus !== "CONFIRMED" && currentStatus !== "COMPLETED" && currentStatus !== "CANCELED" && (
                <button
                  type="button"
                  onClick={() => handleMutateStatus("CONFIRMED")}
                  className="w-full text-left px-3 py-2 hover:bg-[var(--surface-subtle)] flex items-center gap-2 text-[var(--foreground)] transition-colors"
                >
                  <span className="text-emerald-600 font-bold"><Icon name="check" /></span>
                  <span>Confirmar turno</span>
                </button>
              )}

              {currentStatus !== "WAITING_ROOM" && currentStatus !== "COMPLETED" && currentStatus !== "CANCELED" && (
                <button
                  type="button"
                  onClick={() => handleMutateStatus("WAITING_ROOM")}
                  className="w-full text-left px-3 py-2 hover:bg-[var(--surface-subtle)] flex items-center gap-2 text-[var(--foreground)] transition-colors"
                >
                  <span className="text-purple-600 font-bold"><Icon name="waiting" /></span>
                  <span>En sala de espera</span>
                </button>
              )}

              {currentStatus !== "IN_PROGRESS" && currentStatus !== "COMPLETED" && currentStatus !== "CANCELED" && (
                <button
                  type="button"
                  onClick={() => handleMutateStatus("IN_PROGRESS")}
                  className="w-full text-left px-3 py-2 hover:bg-[var(--surface-subtle)] flex items-center gap-2 text-[var(--foreground)] transition-colors"
                >
                  <span className="text-amber-600 font-bold"><Icon name="chair" /></span>
                  <span>Pasar a sillón</span>
                </button>
              )}

              {currentStatus !== "COMPLETED" && currentStatus !== "CANCELED" && (
                <button
                  type="button"
                  onClick={() => handleMutateStatus("COMPLETED")}
                  className="w-full text-left px-3 py-2 hover:bg-[var(--surface-subtle)] flex items-center gap-2 text-[var(--foreground)] transition-colors"
                >
                  <span className="text-zinc-600 font-bold"><Icon name="complete" /></span>
                  <span>Completar cita</span>
                </button>
              )}

              {currentStatus !== "NO_SHOW" && currentStatus !== "COMPLETED" && currentStatus !== "CANCELED" && (
                <button
                  type="button"
                  onClick={() => handleMutateStatus("NO_SHOW")}
                  className="w-full text-left px-3 py-2 hover:bg-[var(--surface-subtle)] flex items-center gap-2 text-[var(--foreground)] transition-colors"
                >
                  <span className="text-orange-600 font-bold"><Icon name="absent" /></span>
                  <span>No asistió</span>
                </button>
              )}

              <div className="border-t border-[var(--border)] my-1" />

              {/* Acciones de Cobro y Contacto */}
              <button
                type="button"
                onClick={handleTriggerPayment}
                className="w-full text-left px-3 py-2 hover:bg-[var(--surface-subtle)] flex items-center gap-2 text-[var(--primary)] font-semibold transition-colors"
              >
                <span><Icon name="pay" /></span>
                <span>Registrar cobro</span>
              </button>

              <button
                type="button"
                onClick={handleTriggerWhatsApp}
                className="w-full text-left px-3 py-2 hover:bg-[var(--surface-subtle)] flex items-center gap-2 text-emerald-600 font-semibold transition-colors"
              >
                <span className="w-3.5 h-3.5 flex items-center justify-center">
                  {Icons.whatsappReal}
                </span>
                <span>Enviar WhatsApp</span>
              </button>

              {currentStatus !== "CANCELED" && currentStatus !== "COMPLETED" && (
                <>
                  <div className="border-t border-[var(--border)] my-1" />
                  <button
                    type="button"
                    onClick={() => {
                      setIsMenuOpen(false);
                      setShowCancelPrompt(true);
                    }}
                    className="w-full text-left px-3 py-2 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-rose-600 font-medium transition-colors"
                  >
                    <Icon name="cancel" /> Cancelar cita...
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      }
    >
      {/* CUERPO DEL BOTTOMSHEET: 100% DATOS DE LECTURA */}
      <div className="flex flex-col gap-4 text-xs">
        {isLoading ? (
          <div className="flex flex-col gap-3.5 py-2 animate-pulse">
            <div className="p-3 rounded-xl border border-[var(--border)]/70 bg-[var(--surface-subtle)] space-y-2">
              <div className="h-4 bg-[var(--border)]/50 rounded w-1/3" />
              <div className="h-3 bg-[var(--border)]/30 rounded w-1/2" />
            </div>
            <div className="p-3 rounded-xl border border-[var(--border)]/70 bg-[var(--surface-subtle)] space-y-2">
              <div className="h-4 bg-[var(--border)]/50 rounded w-2/5" />
              <div className="h-3 bg-[var(--border)]/30 rounded w-3/4" />
            </div>
            <div className="p-3 rounded-xl border border-[var(--border)]/70 bg-[var(--surface-subtle)] space-y-2">
              <div className="h-4 bg-[var(--border)]/50 rounded w-1/4" />
              <div className="h-3 bg-[var(--border)]/30 rounded w-full" />
            </div>
          </div>
        ) : errorMessage ? (
          <div
            role="alert"
            className="p-5 rounded-xl border border-rose-500/25 bg-rose-500/5 text-center flex flex-col items-center gap-2.5"
          >
            <div className="w-8 h-8 rounded-full bg-rose-500/10 text-rose-600 flex items-center justify-center text-sm font-bold">
              ⚠️
            </div>
            <p className="text-xs font-semibold text-rose-700 dark:text-rose-300">
              {errorMessage}
            </p>
            <p className="text-[11px] text-[var(--muted)]">
              No fue posible obtener los datos actualizados de la cita.
            </p>
            <button
              type="button"
              onClick={() => {
                setErrorMessage(null);
                refetchAppointment();
              }}
              className="mt-1 px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold hover:bg-[var(--surface-subtle)] transition-colors"
            >
              Reintentar
            </button>
          </div>
        ) : isEditing && editingAppointment && editingAppointment.rowVersion !== undefined ? (
          <EditAppointmentDetails
            appointment={editingAppointment}
            rowVersion={editingAppointment.rowVersion}
            timeZone={timeZone}
            onCancel={() => setEditingAppointment(null)}
            onSaved={(updated) => {
              setAppointment(updated);
              setEditingAppointment(null);
            }}
          />
        ) : (
          <>
            {statusError && (
              <p role="alert" className="p-3 rounded-xl border border-rose-500/25 bg-rose-500/5 text-xs font-medium text-rose-700 dark:text-rose-300">
                {statusError}
              </p>
            )}
            {/* Modal de confirmación de cancelación en caso de activarse desde los 3 puntos */}
            {showCancelPrompt && (
              <div className="p-3.5 rounded-xl border border-rose-500/30 bg-rose-500/5 flex flex-col gap-2.5">
                <p className="font-semibold text-rose-700 dark:text-rose-300">
                  Motivo de cancelación de la cita:
                </p>
                <input
                  type="text"
                  placeholder="Ej. Paciente reprogramó por emergencia..."
                  value={cancelReasonInput}
                  onChange={(e) => setCancelReasonInput(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-md border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--foreground)] focus:outline-none focus:ring-1 focus:ring-rose-500"
                />
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowCancelPrompt(false)}
                    className="px-2.5 py-1 text-xs text-[var(--muted)] hover:text-[var(--foreground)]"
                  >
                    Volver
                  </button>
                  <button
                    type="button"
                    onClick={() => handleMutateStatus("CANCELED")}
                    disabled={isUpdatingStatus}
                    className="px-3 py-1 rounded-lg bg-rose-600 text-white font-medium text-xs hover:bg-rose-700 active:scale-95 transition-all"
                  >
                    Confirmar Cancelación
                  </button>
                </div>
              </div>
            )}

            {/* SECCIÓN 1: Paciente / Persona (Read-only) */}
            <div className="p-3.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] flex flex-col gap-2">
              <span className="text-[10px] uppercase tracking-wider text-[var(--muted)] font-semibold">
                Paciente / Titular de la Cita
              </span>
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[var(--foreground)] truncate">
                    {patientDetails?.name || "Paciente no especificado"}
                  </p>
                  <div className="flex items-center gap-3 text-[11px] text-[var(--muted)] tabular-nums mt-0.5">
                    {patientDetails?.phone && (
                      <span><Icon name="phone" /> {patientDetails.phone}</span>
                    )}
                    {patientDetails?.email && (
                      <span>✉ {patientDetails.email}</span>
                    )}
                    {patientDetails?.documentNumber && (
                      <span>Doc: {patientDetails.documentNumber}</span>
                    )}
                  </div>
                </div>

                {patientDetails?.phone && (
                  <a
                    href={`tel:+${normalizePhoneNumber(patientDetails.phone, "591")}`}
                    className="shrink-0 h-8 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--background)] hover:border-[var(--primary)]/40 text-[var(--muted)] hover:text-[var(--foreground)] text-xs flex items-center gap-1 transition-all"
                  >
                    <span className="w-3.5 h-3.5 flex items-center justify-center">
                      {Icons.phoneCall}
                    </span>
                    <span>Llamar</span>
                  </a>
                )}
              </div>
            </div>

            {/* Atención clínica: solo con la cita ya leída del backend (estado y sucursal reales) */}
            {appointment?.organizationId && appointment.patientId && appointment.branchId && (
              <AppointmentEncounterActions
                layout="panel"
                patientId={appointment.patientId}
                appointmentId={appointment.id}
                appointmentStatus={appointment.status}
                onRegisterProcedure={() =>
                  onRegisterProcedure?.({
                    patientId: appointment.patientId,
                    appointmentId: appointment.id,
                    branchId: appointment.branchId,
                    label: [patientDetails?.name, `${startTimeStr} – ${endTimeStr}`].filter(Boolean).join(" · "),
                    patientName: patientDetails?.name,
                  })
                }
              />
            )}

            {/* SECCIÓN 2: Programación & Horario (Read-only) */}
            <div className="grid grid-cols-2 gap-3">
              <div className="p-3.5 rounded-xl border border-[var(--border)] bg-[var(--surface)]">
                <span className="text-[10px] uppercase tracking-wider text-[var(--muted)] font-semibold block mb-1">
                  Horario Asignado
                </span>
                <p className="tabular-nums text-sm font-bold text-[var(--foreground)]">
                  {startTimeStr} – {endTimeStr}
                </p>
                <span className="text-[10px] text-[var(--muted)] tabular-nums">
                  Duración estimada: {durationMinutes} min
                </span>
              </div>

              <div className="p-3.5 rounded-xl border border-[var(--border)] bg-[var(--surface)]">
                <span className="text-[10px] uppercase tracking-wider text-[var(--muted)] font-semibold block mb-1">
                  Fecha Civil
                </span>
                <p className="text-xs font-semibold text-[var(--foreground)] capitalize truncate">
                  {dateFormatted}
                </p>
                <span className="text-[10px] text-[var(--muted)]">
                  Turno presencial
                </span>
              </div>
            </div>

            {/* SECCIÓN 3: Motivo de la cita (Read-only) */}
            <div className="p-3.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] flex flex-col gap-1">
              <span className="text-[10px] uppercase tracking-wider text-[var(--muted)] font-semibold">
                Motivo
              </span>
              <p className="font-medium text-xs text-[var(--foreground)]">
                {appointmentLabel}
              </p>
              <span className="text-[10px] text-[var(--muted)] tabular-nums">
                {durationMinutes} min
              </span>
            </div>

            <dl className="grid gap-3 rounded-xl border border-border bg-surface p-3.5 sm:grid-cols-2">
              <div>
                <dt className="mb-0.5 text-xs text-muted">Profesional tratante</dt>
                <dd className="break-words text-sm font-semibold text-foreground">{practitioner?.name ?? "Por asignar"}</dd>
                {canEdit && (
                  <button
                    type="button"
                    className="mt-1 min-h-11 rounded-sm text-sm font-semibold text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-ring"
                    onClick={() => {
                      setIsMenuOpen(false);
                      setEditingAppointment(appointment);
                    }}
                  >
                    Editar cita
                  </button>
                )}
              </div>
              {branchName && (
                <div>
                  <dt className="mb-0.5 text-xs text-muted">Sucursal</dt>
                  <dd className="break-words text-sm font-semibold text-foreground">{branchName}</dd>
                </div>
              )}
            </dl>

            {/* SECCIÓN 5: Notas Clínicas & Motivo (Read-only) */}
            <div className="p-3.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] flex flex-col gap-1.5">
              <span className="text-[10px] uppercase tracking-wider text-[var(--muted)] font-semibold">
                Motivo / Observaciones Clínicas
              </span>
              <div className="p-2.5 rounded-lg bg-[var(--background)] border border-[var(--border)]/70 text-xs text-[var(--foreground)] min-h-[3rem]">
                {appointment?.notes?.trim() || appointment?.reason?.trim() || "Sin notas registradas para esta cita."}
              </div>
            </div>
          </>
        )}
      </div>
    </BottomSheet>
  );
}
