"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Icons } from "@/shared/components/ui/Icons";
import { MobileFloatingActionMenu, PullToRefresh } from "@/shared/components/ui";
import { WhatsAppModal } from "@/shared/components/ui/WhatsAppModal";
import { PaymentPromptModal } from "@/shared/components/ui/PaymentPromptModal";
import { CreateAppointmentModal, AppointmentDetailSheet } from "@/modules/clinic/components";
import { CreatePatientDialog } from "@/features/patient/components/create-patient-dialog";
import { useAppointmentProcedureFlow } from "@/features/clinical-encounter/components/appointment-procedure-flow";
import type { DentalWhatsAppContext, WhatsAppTemplateKey } from "@/shared/utils/whatsapp-generator";
import { usePractitionerLookup } from "@/modules/clinic/hooks";
import { useAgendaAppointments, isAppointmentOverdue as checkIsAppointmentOverdue, isPersonaAppointment, toProcedureTarget } from "./agenda/hooks/useAgendaAppointments";
import { type Appointment, DEFAULT_APPOINTMENT_LABEL } from "./agenda/model";
import { AgendaHeader } from "./agenda/AgendaHeader";
import { AgendaMetricsStrip } from "./agenda/AgendaMetricsStrip";
import { isModuleNotInPlanError } from "@/shared/plan/module-not-in-plan";
import { AgendaTimeline } from "./agenda/AgendaTimeline";
import { buildAppointmentWhatsAppContext, defaultWhatsAppTemplate } from "./agenda/whatsapp-context";
import { useAuthenticatedSession } from "@/infrastructure/auth/authenticated-session";

export function isAppointmentOverdue(apt: Appointment, nowDateStr: string, nowMinutes: number): boolean {
  return checkIsAppointmentOverdue(apt, nowDateStr, nowMinutes);
}

// initialDate / initialPractitionerMembershipId: `?date=` y `?practitioner=` ya validados por la página (HAG-153).
type AgendaProps = { initialCitaId?: string; initialDate?: string; initialPractitionerMembershipId?: string };

export default function Agenda({ initialCitaId, initialDate, initialPractitionerMembershipId }: AgendaProps) {
  const router = useRouter();
  // Nombre real de la organización; si falta, el generador usa un texto neutro.
  const clinicName = useAuthenticatedSession().context.organizationName?.trim() || undefined;
  const agenda = useAgendaAppointments({ initialDate, initialPractitionerMembershipId });
  const doctorOf = usePractitionerLookup();
  const procedureFlow = useAppointmentProcedureFlow(() => void agenda.refetch());
  const [waContext, setWaContext] = useState<DentalWhatsAppContext | null>(null);
  const [waTemplate, setWaTemplate] = useState<WhatsAppTemplateKey>("confirmacion");
  const [isWaOpen, setIsWaOpen] = useState(false);
  const [paymentPromptAppointment, setPaymentPromptAppointment] = useState<Appointment | null>(null);
  const [isCreateApptOpen, setIsCreateApptOpen] = useState(false);
  const [isCreatePatientOpen, setIsCreatePatientOpen] = useState(false);
  // `/agenda?citaId=…` (p.ej. desde el dashboard) abre directamente el detalle de esa cita.
  const [selectedDetailCitaId, setSelectedDetailCitaId] = useState<string | null>(initialCitaId ?? null);
  const [isDetailSheetOpen, setIsDetailSheetOpen] = useState(Boolean(initialCitaId));

  // El cobro vive en la cuenta del paciente; una persona sin ficha no tiene cuenta.
  const openPatientAccount = (patientId?: string | null) => {
    if (patientId) router.push(`/patients/${encodeURIComponent(patientId)}/account`);
  };

  const handleOpenWhatsApp = (apt: Appointment) => {
    setWaContext(buildAppointmentWhatsAppContext(apt, doctorOf(apt.professionalId)?.name, clinicName));
    setWaTemplate(defaultWhatsAppTemplate(apt.status));
    setIsWaOpen(true);
  };

  const handleRefreshAppointments = () => agenda.handleRefreshAppointments();

  return (
    <div className="w-full max-w-7xl mx-auto p-4 sm:p-6 lg:p-8 flex flex-col gap-4 pb-24">
      <h1 className="ui-title">Agenda</h1>
      <AgendaHeader
        date={agenda.date} today={agenda.today} dayCounts={agenda.weekCounts} onDateChange={agenda.changeDate} viewMode={agenda.viewMode} onViewModeChange={agenda.setViewMode}
        totalCount={agenda.counters.totalCount} onOpenCreateModal={() => setIsCreateApptOpen(true)} toolbar={agenda.toolbar}
      />

      {procedureFlow.banner}

      <AgendaMetricsStrip
        statusFilter={agenda.statusFilter} onStatusFilterChange={agenda.setStatusFilter}
        totalCount={agenda.counters.totalCount} waitingOrChair={agenda.counters.waitingOrChair}
        confirmedCount={agenda.counters.confirmedCount} noShowCount={agenda.counters.noShowCount}
      />

      {/* El contenido crece con las citas. El único scroll vertical es el de AppShell. */}
      <PullToRefresh onRefresh={handleRefreshAppointments} className="h-auto! shrink-0 overflow-visible!">
        <AgendaTimeline
          viewMode={agenda.viewMode} hourRange={agenda.hourRange} isLoading={agenda.isLoading} isError={agenda.isError} isNotInPlan={isModuleNotInPlanError(agenda.error)} onRetry={() => void agenda.refetch()}
          dayAppts={agenda.dayAppts} expandedId={agenda.expandedId} onToggleExpand={agenda.handleToggleExpand}
          nowDateStr={agenda.nowDateStr} nowMinutes={agenda.nowMinutes} now={agenda.now} onOpenCreateModal={() => setIsCreateApptOpen(true)}
          onOpenDetail={(aptId) => {
            setSelectedDetailCitaId(aptId); setIsDetailSheetOpen(true);
          }}
          onOpenWhatsApp={handleOpenWhatsApp}
          onStatusChange={(id, status) => {
            agenda.handleQuickStatusChange(id, status, (completed) => {
              // Solo un paciente con ficha tiene cuenta donde registrar el cobro.
              if (completed.patientId && !isPersonaAppointment(completed)) setPaymentPromptAppointment(completed);
            });
          }}
          onRegisterProcedure={(apt) => { const target = toProcedureTarget(apt); if (target) procedureFlow.open(target); }}
        />
      </PullToRefresh>

      <MobileFloatingActionMenu
        ariaLabel="Acciones rápidas de agenda"
        className="md:hidden"
        actions={[
          { label: "Nueva Cita", icon: Icons.calendar, variant: "primary", onClick: () => setIsCreateApptOpen(true) },
          { label: "Nuevo Paciente", icon: Icons.users, onClick: () => setIsCreatePatientOpen(true) },
        ]}
      />

      <WhatsAppModal isOpen={isWaOpen} onClose={() => setIsWaOpen(false)} context={waContext} defaultTemplate={waTemplate} />

      {paymentPromptAppointment && (
        <PaymentPromptModal
          isOpen={!!paymentPromptAppointment}
          onClose={() => setPaymentPromptAppointment(null)}
          onConfirmPayment={() => {
            const { patientId } = paymentPromptAppointment;
            setPaymentPromptAppointment(null);
            openPatientAccount(patientId);
          }}
          patientName={paymentPromptAppointment.patientName || paymentPromptAppointment.personName || "Paciente sin nombre"}
          reasonLabel={paymentPromptAppointment.reasonLabel || DEFAULT_APPOINTMENT_LABEL}
        />
      )}

      <CreateAppointmentModal open={isCreateApptOpen} initialDate={agenda.date} onClose={() => setIsCreateApptOpen(false)} onSuccess={() => void agenda.refetch()} />
      {isCreatePatientOpen && (
        <CreatePatientDialog
          onClose={() => setIsCreatePatientOpen(false)}
          onCreated={(patient) => router.push(`/patients/${encodeURIComponent(patient.id)}`)}
        />
      )}
      <AppointmentDetailSheet
        open={isDetailSheetOpen}
        citaId={selectedDetailCitaId}
        initialAppointment={agenda.appointmentDtos.find((a) => a.id === selectedDetailCitaId)}
        onClose={() => { setIsDetailSheetOpen(false); setSelectedDetailCitaId(null); }}
        onStatusUpdated={() => void agenda.refetch()}
        onOpenPayment={(_citaId, patientId) => { setIsDetailSheetOpen(false); openPatientAccount(patientId); }}
        onOpenWhatsApp={(patientName, patientPhone, serviceName, dateStr, timeStr) => {
          setIsDetailSheetOpen(false);
          setWaContext({ patientName, patientPhone, serviceName, dateStr, timeStr, clinicName });
          setWaTemplate("confirmacion");
          setIsWaOpen(true);
        }}
        onRegisterProcedure={(target) => { setIsDetailSheetOpen(false); setSelectedDetailCitaId(null); procedureFlow.open(target, { afterSheetClose: true }); }}
      />
      {procedureFlow.modal}
    </div>
  );
}
