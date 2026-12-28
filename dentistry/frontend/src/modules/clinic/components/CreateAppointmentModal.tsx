"use client";

import { Icon } from "@app/ui/icons";
import { ModuleNotInPlanNotice } from "@/shared/components/plan/ModuleNotInPlanNotice";
import { isModuleNotInPlanError, moduleNotInPlanMessage } from "@/shared/plan/module-not-in-plan";
import { useState, useEffect, useCallback } from "react";
import {
  ResponsiveModal,
  Button,
  Input,
  Select,
  Icons,
  Combobox,
  ComboboxOption,
  DatePicker,
  TimePicker,
} from "@/shared/components/ui";
import { useTimeZoneResolver } from "@/shared/time/use-time-zone";
import { todayIn, wallTimeToInstant } from "@/shared/time/zoned-time";
import {
  fetchPatients,
  createPatient,
} from "@/features/patient/services/patient.service";
import {
  useCurrentSession,
  useCreateAppointment,
  usePractitioners,
} from "@/modules/clinic/hooks";
import { MANAGE_APPOINTMENTS_PERMISSION, type AppointmentDto } from "@/modules/clinic/api/appointments";
import {
  DEFAULT_APPOINTMENT_DURATION_MINUTES,
  addMinutesToWallTime,
  normalizePrefillDuration,
  normalizePrefillTime,
} from "@/modules/clinic/utils/appointment-prefill";

const UNASSIGNED_OPTION = { value: "", label: "Sin asignar / Por definir" };

interface CreateAppointmentModalProps {
  open: boolean;
  initialPatientId?: string;
  /** Nombre del paciente inicial: se muestra aunque no esté entre los primeros 15 del buscador. */
  initialPatient?: { id: string; label: string };
  initialDate?: string;
  /** Hora de inicio "HH:mm" en la zona de la sucursal; sin ella se conserva la del formulario. */
  initialTime?: string;
  /** Duración en minutos para calcular el fin; sin ella se usan 30. */
  initialDurationMinutes?: number;
  /** Motivo de la consulta; sin él se conserva el texto del formulario. */
  initialReason?: string;
  branchId?: string;
  practitionerMembershipId?: string;
  onClose: () => void;
  onSuccess?: (appointment: AppointmentDto) => void;
}

const formatLocalPhone = (phone?: string | null): string => {
  if (!phone || phone === "-") return "";
  return phone.replace(/^\+?(?:591)?[\s-]*/, "").trim();
};

// Opciones del buscador: solo nombre y teléfono local.
const toPatientOptions = (
  items: { id: string; fullName: string; phone?: string | null }[],
): ComboboxOption[] =>
  items.map((p) => {
    const cleanPhone = formatLocalPhone(p.phone);
    return {
      value: p.id,
      label: p.fullName,
      description: cleanPhone ? cleanPhone : undefined,
    };
  });

export function CreateAppointmentModal({
  open,
  initialPatientId,
  initialPatient,
  initialDate,
  initialTime,
  initialDurationMinutes,
  initialReason,
  branchId: propBranchId,
  practitionerMembershipId: propPractitionerId,
  onClose,
  onSuccess,
}: CreateAppointmentModalProps) {
  // La sucursal sale de la prop o de la sesión (/auth/me): desde HAG-103 el token lleva
  // una sola sucursal, la activa; nunca de un valor fijo.
  const { data: session } = useCurrentSession();
  const createApptMutation = useCreateAppointment();
  const activeBranchId = propBranchId || session?.context.branchIds?.[0] || "";
  const canChoosePractitioner = session?.permissions.includes(MANAGE_APPOINTMENTS_PERMISSION) ?? false;

  // Profesionales reales de la sucursal de la cita (GET /practitioners).
  const practitionersQuery = usePractitioners(activeBranchId || undefined, {
    enabled: open && Boolean(activeBranchId),
  });
  const practitioners = practitionersQuery.data ?? [];
  const practitionerOptions = [
    UNASSIGNED_OPTION,
    ...practitioners.map((practitioner) => ({
      value: practitioner.membershipId,
      label: practitioner.roleName
        ? `${practitioner.displayName} (${practitioner.roleName})`
        : practitioner.displayName,
    })),
  ];
  // null: el usuario no eligió; por defecto la prop o uno mismo si atiende en la sucursal.
  const [practitionerChoice, setPractitionerChoice] = useState<string | null>(null);
  const selfPractitioner = practitioners.find((practitioner) => practitioner.membershipId === session?.context.membershipId);
  const defaultPractitionerId =
    propPractitionerId ??
    selfPractitioner?.membershipId ?? "";
  const activePractitionerId = practitionerChoice ?? defaultPractitionerId;

  // Booking target: Paciente registrado o Persona (Registro Rápido)
  const [bookingType, setBookingType] = useState<"patient" | "person">(
    "patient",
  );
  const [personMode, setPersonMode] = useState<"new" | "existing">("new");

  // Fecha y hora de pared de la sucursal de la cita (no la del navegador).
  const timeZoneOf = useTimeZoneResolver();
  const todayIso = todayIn(timeZoneOf(activeBranchId));

  const [form, setForm] = useState({
    patientId: initialPatientId || "",
    date: initialDate || todayIso,
    startTime: "09:00",
    endTime: "",
    notes: "",
  });

  // Duración con la que se calcula el fin mientras el usuario no lo fije a mano.
  const [durationMinutes, setDurationMinutes] = useState(DEFAULT_APPOINTMENT_DURATION_MINUTES);

  const [personForm, setPersonForm] = useState({
    fullName: "",
    phone: "",
    email: "",
  });

  const [selectedPersonId, setSelectedPersonId] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Real API State (No Mocks)
  const [patientOptions, setPatientOptions] = useState<ComboboxOption[]>([]);
  const [isLoadingPatients, setIsLoadingPatients] = useState(false);
  // Mientras siga elegido, el paciente indicado al abrir figura entre las opciones para que se vea su nombre.
  const patientOptionsWithInitial =
    initialPatient &&
    form.patientId === initialPatient.id &&
    !patientOptions.some((option) => option.value === initialPatient.id)
      ? [{ value: initialPatient.id, label: initialPatient.label }, ...patientOptions]
      : patientOptions;

  // Search patients asynchronously from API: Only Name and Clean Phone
  const handleSearchPatients = useCallback(async (searchQuery: string) => {
    setIsLoadingPatients(true);
    try {
      const result = await fetchPatients({
        search: searchQuery.trim() || undefined,
        pageSize: 15,
      });
      setPatientOptions(toPatientOptions(result.items));
    } catch {
      // Fallback
    } finally {
      setIsLoadingPatients(false);
    }
  }, []);

  // Al abrir (o si cambian los valores iniciales con el modal abierto) se
  // reinicia el formulario durante el render, sin pintar antes el anterior.
  const prefillTime = normalizePrefillTime(initialTime);
  const prefillDuration = normalizePrefillDuration(initialDurationMinutes);
  const resetKey = open
    ? `${initialPatientId ?? ""}|${initialDate ?? ""}|${todayIso}|${prefillTime ?? ""}|${prefillDuration ?? ""}|${initialReason ?? ""}`
    : null;
  const [lastResetKey, setLastResetKey] = useState<string | null>(null);
  if (resetKey !== lastResetKey) {
    setLastResetKey(resetKey);
    if (resetKey !== null) {
      setForm((prev) => ({
        ...prev,
        patientId: initialPatientId || "",
        date: initialDate || todayIso,
        endTime: "",
        // Solo lo indicado al abrir reemplaza la hora y el motivo anteriores.
        ...(prefillTime ? { startTime: prefillTime } : {}),
        ...(initialReason !== undefined ? { notes: initialReason } : {}),
      }));
      setDurationMinutes(prefillDuration ?? DEFAULT_APPOINTMENT_DURATION_MINUTES);
      setPersonForm({
        fullName: "",
        phone: "",
        email: "",
      });
      setSelectedPersonId("");
      setPractitionerChoice(null);
      setErrors({});
      setIsLoadingPatients(true);
    }
  }

  // Cargar la primera página de pacientes es sincronizar con la API: va en un
  // efecto, y la marca de carga se puso arriba durante el render.
  useEffect(() => {
    if (resetKey === null) return;
    let active = true;
    fetchPatients({ pageSize: 15 })
      .then((result) => {
        if (active) setPatientOptions(toPatientOptions(result.items));
      })
      .catch(() => {
        // Sin opciones: el buscador permite reintentar escribiendo.
      })
      .finally(() => {
        if (active) setIsLoadingPatients(false);
      });
    return () => {
      active = false;
    };
  }, [resetKey]);

  const set = (k: keyof typeof form, v: string) => {
    setForm((f) => ({ ...f, [k]: v }));
    setErrors((e) => ({ ...e, [k]: "" }));
  };

  const setPerson = (k: string, v: string) => {
    setPersonForm((f) => ({ ...f, [k]: v }));
    setErrors((e) => ({ ...e, [k]: "" }));
  };

  // El fin sigue a la hora de inicio con la duración vigente hasta que se ajuste a mano.
  const calcEnd = (start = form.startTime) => addMinutesToWallTime(start, durationMinutes);

  const validate = () => {
    const e: Record<string, string> = {};

    if (bookingType === "patient") {
      if (!form.patientId) e.patientId = "Selecciona un paciente registrado";
    } else {
      if (personMode === "new") {
        if (!personForm.fullName.trim())
          e.fullName = "El nombre completo es obligatorio";
        // Teléfono es 100% opcional para Persona / Registro Rápido
      } else {
        if (!selectedPersonId)
          e.personId = "Selecciona una persona de la lista";
      }
    }

    if (!form.date) e.date = "Selecciona una fecha";
    if (!activeBranchId) {
      e.form = "Tu usuario no tiene una sucursal asignada. Pide a un administrador que te asigne una.";
    }

    return e;
  };

  const handleClose = () => {
    setErrors({});
    onClose();
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const eMap = validate();
    if (Object.keys(eMap).length) {
      setErrors(eMap);
      return;
    }

    setIsSubmitting(true);
    const endTime = form.endTime || calcEnd(form.startTime) || "09:30";
    const timeZone = timeZoneOf(activeBranchId);
    const scheduledStartAt = wallTimeToInstant(form.date, form.startTime, timeZone);
    const scheduledEndAt = wallTimeToInstant(form.date, endTime, timeZone);
    if (!scheduledStartAt || !scheduledEndAt) {
      setErrors({ startTime: "Indica una fecha y una hora válidas." });
      setIsSubmitting(false);
      return;
    }

    try {
      let finalPatientId = form.patientId;

      // Si el modo es Persona nueva, registrar de forma simplificada
      if (bookingType === "person") {
        if (personMode === "new") {
          const parts = personForm.fullName.trim().split(/\s+/);
          const firstName = parts[0] || "Persona";
          const lastName = parts.slice(1).join(" ") || "-";
          const cleanPhone = personForm.phone.trim() || undefined;

          const createdPatient = await createPatient({
            firstName,
            lastName,
            phone: cleanPhone,
            email: personForm.email.trim() || undefined,
            notes: `Registro rápido de persona en cita: ${form.notes.trim()}`,
          });
          finalPatientId = createdPatient.id;
        } else {
          finalPatientId = selectedPersonId;
        }
      }

      const newAppt = await createApptMutation.mutateAsync({
        branchId: activeBranchId,
        patientId: finalPatientId,
        ...(canChoosePractitioner ? { practitionerMembershipId: activePractitionerId || undefined } : {}),
        scheduledStartAt,
        scheduledEndAt,
        // La agenda, el dashboard y WhatsApp muestran `reason`: el campo del
        // modal es el motivo de la consulta.
        reason: form.notes.trim() || undefined,
      });

      onSuccess?.(newAppt);
      handleClose();
    } catch (err) {
      setErrors({
        form:
          (isModuleNotInPlanError(err) && moduleNotInPlanMessage(session?.plan != null)) ||
          (err instanceof Error && err.message) ||
          "Error al crear la cita en el servidor. Inténtalo nuevamente.",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Sticky bottom footer actions
  const modalFooter = (
    <div className="flex items-center justify-end gap-3 w-full">
      <div className="flex items-center gap-2.5">
        <Button
          type="button"
          variant="outline"
          onClick={handleClose}
          disabled={isSubmitting || createApptMutation.isPending}
          className="rounded-xl"
        >
          Cancelar
        </Button>
        <Button
          type="submit"
          form="create-appointment-form"
          variant="primary"
          disabled={isSubmitting || createApptMutation.isPending}
          className="rounded-xl shadow-xs"
        >
          {isSubmitting || createApptMutation.isPending ? (
            <span className="flex items-center gap-1.5">
              <span className="animate-spin text-xs">⏳</span>
              <span>Guardando cita...</span>
            </span>
          ) : (
            "Agendar Cita"
          )}
        </Button>
      </div>
    </div>
  );

  return (
    <ResponsiveModal
      open={open}
      onClose={handleClose}
      title="Agendar Nueva Cita"
      subtitle="Programar turno con paciente registrado o registro rápido de persona"
      icon={Icons.calendar}
      breakpoint={768}
      snapPoint="auto"
      maxWidth="max-w-2xl"
      footer={modalFooter}
    >
      <form
        id="create-appointment-form"
        onSubmit={handleSubmit}
        className="flex flex-col gap-5"
      >
        {errors.form && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-xs text-rose-700 dark:text-rose-400 flex items-center gap-2"
          >
            <span className="text-sm shrink-0">⚠️</span>
            <span>{errors.form}</span>
          </div>
        )}

        {/* ── PASO 1: Destinatario de la Cita (Resaltado con círculo y fondo primary) ── */}
        <div>
          <div className="flex items-center gap-2 mb-3">
            <span className="w-6 h-6 rounded-full bg-[var(--primary)] text-[var(--primary-foreground)] flex items-center justify-center text-xs font-bold shrink-0 shadow-2xs">
              1
            </span>
            <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--foreground)]">
              Destinatario de la Cita
            </h3>
          </div>

          {/* Toggle minimalista: Paciente vs Persona / Registro Rápido */}
          <div className="flex items-center gap-2 p-1 bg-[var(--background)] border border-[var(--border)] rounded-md mb-3">
            <button
              type="button"
              onClick={() => {
                setBookingType("patient");
                setErrors({});
              }}
              className={`flex-1 py-1.5 px-3 text-xs font-semibold rounded-md transition-all ${
                bookingType === "patient"
                  ? "bg-[var(--surface-elevated)] text-[var(--foreground)] shadow-xs"
                  : "text-[var(--muted)] hover:text-[var(--foreground)]"
              }`}
            >
              <Icon name="user" /> Paciente
            </button>
            <button
              type="button"
              onClick={() => {
                setBookingType("person");
                setErrors({});
              }}
              className={`flex-1 py-1.5 px-3 text-xs font-semibold rounded-md transition-all ${
                bookingType === "person"
                  ? "bg-[var(--surface-elevated)] text-[var(--foreground)] shadow-xs"
                  : "text-[var(--muted)] hover:text-[var(--foreground)]"
              }`}
            >
              <Icon name="addUser" /> Registro rápido
            </button>
          </div>

          {bookingType === "patient" ? (
            <div>
              <label className="block text-xs font-semibold text-[var(--foreground)] mb-1">
                Buscar Paciente Registrado *
              </label>
              <Combobox
                options={patientOptionsWithInitial}
                value={form.patientId}
                onChange={(v) => set("patientId", v)}
                onSearchChange={handleSearchPatients}
                loading={isLoadingPatients}
                placeholder="Escribe el nombre o teléfono del paciente..."
                searchPlaceholder="Buscar por nombre o teléfono..."
                emptyMessage="No se encontraron pacientes registrados"
                error={errors.patientId}
              />
              <p className="text-[11px] text-[var(--muted)] mt-1">
                Búsqueda en tiempo real conectada a la base de datos de
                pacientes.
              </p>
            </div>
          ) : (
            <div className="space-y-3 p-3.5 rounded-md border border-[var(--primary)]/20 bg-[var(--primary)]/5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--foreground)]">
                  Datos de la Persona
                </span>
                <div className="flex items-center gap-1.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setPersonMode("new")}
                    className={`px-2 py-0.5 rounded-md text-[11px] font-medium transition-colors ${
                      personMode === "new"
                        ? "bg-[var(--primary)] text-[var(--primary-foreground)]"
                        : "text-[var(--muted)] hover:text-[var(--foreground)]"
                    }`}
                  >
                    Nueva Persona
                  </button>
                  <button
                    type="button"
                    onClick={() => setPersonMode("existing")}
                    className={`px-2 py-0.5 rounded-md text-[11px] font-medium transition-colors ${
                      personMode === "existing"
                        ? "bg-[var(--primary)] text-[var(--primary-foreground)]"
                        : "text-[var(--muted)] hover:text-[var(--foreground)]"
                    }`}
                  >
                    Existente
                  </button>
                </div>
              </div>

              {personMode === "new" ? (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-[var(--foreground)] mb-1">
                      Nombre Completo *
                    </label>
                    <Input
                      placeholder="Ej. Carlos Mendoza"
                      value={personForm.fullName}
                      onChange={(e) => setPerson("fullName", e.target.value)}
                      error={errors.fullName}
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-[var(--foreground)] mb-1">
                        Teléfono Celular (Opcional)
                      </label>
                      <Input
                        type="tel"
                        placeholder="Ej. 76543210"
                        value={personForm.phone}
                        onChange={(e) => setPerson("phone", e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[var(--foreground)] mb-1">
                        Correo Electrónico (Opcional)
                      </label>
                      <Input
                        type="email"
                        placeholder="carlos@example.com"
                        value={personForm.email}
                        onChange={(e) => setPerson("email", e.target.value)}
                      />
                    </div>
                  </div>
                </>
              ) : (
                <div>
                  <label className="block text-xs font-semibold text-[var(--foreground)] mb-1">
                    Buscar Persona en el Directorio *
                  </label>
                  <Combobox
                    options={patientOptions}
                    value={selectedPersonId}
                    onChange={(v) => setSelectedPersonId(v)}
                    onSearchChange={handleSearchPatients}
                    loading={isLoadingPatients}
                    placeholder="Seleccionar persona..."
                    searchPlaceholder="Buscar por nombre o teléfono..."
                    error={errors.personId}
                  />
                </div>
              )}
            </div>
          )}
        </div>

        {/* ── PASO 2: Programación de Horario (DatePicker & TimePicker de @app/ui) ── */}
        <div className="pt-2 border-t border-[var(--border)]/60">
          <div className="flex items-center gap-2 mb-3">
            <span className="w-6 h-6 rounded-full bg-[var(--primary)] text-[var(--primary-foreground)] flex items-center justify-center text-xs font-bold shrink-0 shadow-2xs">
              2
            </span>
            <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--foreground)]">
              Programación de Horario
            </h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <DatePicker
                label="Fecha *"
                value={form.date}
                onChange={(d) => set("date", d)}
                error={errors.date}
                placeholder="Seleccionar fecha"
              />
            </div>

            <div>
              <TimePicker
                label="Hora de Inicio *"
                value={form.startTime}
                onChange={(t) => set("startTime", t)}
                placeholder="09:00"
              />
            </div>

            <div>
              <TimePicker
                label="Fin Estimado"
                value={form.endTime || calcEnd(form.startTime)}
                onChange={(t) => set("endTime", t)}
                placeholder="09:30"
              />
            </div>
          </div>

          {canChoosePractitioner ? <div className="mt-3">
            <label htmlFor="create-appointment-practitioner" className="mb-1 block text-sm font-medium text-foreground">
              Profesional asignado
            </label>
            <Select
              id="create-appointment-practitioner"
              selectSize="sm"
              value={activePractitionerId}
              onChange={(e) => setPractitionerChoice(e.target.value)}
              options={practitionerOptions}
              disabled={practitionersQuery.isLoading}
            />
            {practitionersQuery.isLoading && (
              <p className="mt-1 text-xs text-[var(--muted)]">Cargando profesionales…</p>
            )}
            {isModuleNotInPlanError(practitionersQuery.error) && <ModuleNotInPlanNotice compact />}
            {practitionersQuery.isError && !isModuleNotInPlanError(practitionersQuery.error) && (
              <p className="mt-1 text-xs text-[var(--danger)]">
                No se pudieron cargar los profesionales.{" "}
                <button
                  type="button"
                  className="underline font-semibold"
                  onClick={() => void practitionersQuery.refetch()}
                >
                  Reintentar
                </button>
              </p>
            )}
            {practitionersQuery.isSuccess && practitioners.length === 0 && (
              <p className="mt-1 text-xs text-[var(--muted)]">
                No hay profesionales asignados a esta sucursal; la cita quedará sin asignar.
              </p>
            )}
          </div> : <div className="mt-3 text-sm">
            <p className="text-muted">Profesional asignado</p>
            <p className="font-medium text-foreground">
              {practitionersQuery.isPending || practitionersQuery.isError
                ? "Se determina al guardar"
                : selfPractitioner?.displayName ?? "Por asignar"}
            </p>
          </div>}
        </div>

        {/* Resumen & Notas (Opcional) */}
        <div className="pt-2 border-t border-[var(--border)]/60">
          <label className="block text-xs font-semibold text-[var(--foreground)] mb-1">
            Motivo o Notas de la Consulta (Opcional)
          </label>
          <textarea
            rows={2}
            placeholder="Indicaciones previas, requerimiento de instrumental o urgencia..."
            value={form.notes}
            onChange={(e) => set("notes", e.target.value)}
            className="w-full px-3.5 py-2.5 rounded-md bg-[var(--surface)] border border-[var(--border)] text-sm focus:outline-none focus:ring-1 focus:ring-[var(--primary)] text-[var(--foreground)] placeholder:text-[var(--muted)] resize-none"
          />
        </div>
      </form>
    </ResponsiveModal>
  );
}
