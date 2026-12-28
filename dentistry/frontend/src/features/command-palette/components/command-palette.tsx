"use client";

import { availableCommands, HELP_LABEL, localCommand } from "../command-catalog";
import { CommandHelp } from "./command-help";
import dynamic from "next/dynamic";
import { Icon } from "@app/ui/icons";
import { useId, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { canRegisterPayments } from "@/features/billing/utils/payment-prefill";
import { useInterpretCommand, useResolvePatients } from "@/features/command-palette/hooks/use-command-api";
import {
  handlerFor,
  patientPrefillFromSlots,
  type CommandCapability,
  type CommandContext,
  type CommandOutcome,
} from "@/features/command-palette/registry";
import type {
  CommandActionIntent,
  CommandSlots,
  PatientCandidate,
} from "@/features/command-palette/types/command";
import {
  buildAppointmentRequest,
  candidateDetail,
  candidateFullName,
  candidateToPatient,
  civilDateLabel,
  decideCandidates,
  draftToPrefill,
  patientCriteria,
  slotText,
  type AppointmentDraft,
  type ResolvedPatient,
} from "@/features/command-palette/utils/command-flow";
import { matchPractitioner } from "@/features/command-palette/utils/command-matching";
import {
  COMMAND_MESSAGES,
  interpretErrorMessage,
  patientNotFoundMessage,
  resolveErrorMessage,
} from "@/features/command-palette/utils/command-messages";
import { useGlobalModals } from "@/features/global-modals/global-modal-host";
import { useAuthenticatedSession } from "@/infrastructure/auth/authenticated-session";
import { MANAGE_APPOINTMENTS_PERMISSION } from "@/modules/clinic/api/appointments";
import { listPractitioners, type Practitioner } from "@/modules/clinic/api/practitioners";
import { practitionerQueryKeys, useCreateAppointment } from "@/modules/clinic/hooks";
import { Button } from "@/shared/components/ui";
import { isModuleEnabled } from "@/shared/plan/plan-access";
import { useTimeZone, useTimeZoneResolver } from "@/shared/time/use-time-zone";
import { todayIn } from "@/shared/time/zoned-time";

const AgendaCommand = dynamic(() => import("./agenda-command"));
const TreatmentCommand = dynamic(() => import("./treatment-command"));
const ServiceCommand = dynamic(() => import("./service-command"));

/** Intents que buscan un profesional dictado en el directorio de la sucursal. */
const PRACTITIONER_INTENTS: readonly CommandActionIntent[] = ["appointment.create", "agenda.show"];

/** Máximo que acepta `POST /commands/interpret`. */
const MAX_COMMAND_LENGTH = 300;

type PendingCommand = { intent: CommandActionIntent; slots: CommandSlots; summary: string };

type Step =
  | Extract<CommandOutcome, { kind: "services" | "treatment" | "agenda" }>
  | { kind: "idle" }
  | { kind: "help" }
  | { kind: "working"; label: string; summary?: string }
  | { kind: "message"; message: string; summary?: string; tone: "info" | "error" }
  | { kind: "unknown"; summary: string }
  | { kind: "choose"; command: PendingCommand; candidates: PatientCandidate[]; hasMore: boolean; highlighted: number }
  | { kind: "not-found"; command: PendingCommand; message: string }
  | { kind: "confirm"; summary: string; draft: AppointmentDraft; saving: boolean; error?: string };

const ACTION_BUTTON = "rounded-xl";

/**
 * Paleta de comandos tipo Spotlight (HAG-150): un campo de texto real, sin caja,
 * con el texto grande sobre un fondo opaco. Se escribe o se dicta con el teclado
 * del dispositivo; Enter resuelve los atajos locales o consulta al backend y la acción
 * solo navega o abre un alta con datos. Nada se guarda sin un clic en «Confirmar».
 */
export function CommandPalette({ onClose }: { onClose: () => void }) {
  const session = useAuthenticatedSession();
  const router = useRouter();
  const queryClient = useQueryClient();
  const modals = useGlobalModals();
  const timeZoneOf = useTimeZoneResolver();
  const organizationTimeZone = useTimeZone();
  const interpret = useInterpretCommand();
  const resolve = useResolvePatients();
  const createAppointment = useCreateAppointment();

  const commands = availableCommands(session.plan, session.permissions);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const inputId = useId();
  const hintId = useId();
  const listId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  // Cada orden nueva (o un cambio del texto) invalida las respuestas pendientes de la anterior.
  const sequence = useRef(0);
  const [text, setText] = useState("");
  const [step, setStep] = useState<Step>({ kind: "idle" });

  const branchId = session.context.branchIds[0] ?? "";
  const canChoosePractitioner = session.permissions.includes(MANAGE_APPOINTMENTS_PERMISSION);
  const canCreatePatient =
    isModuleEnabled(session.plan, "patients") && session.permissions.includes("dentistry:patients:create");
  const allows = (capability: CommandCapability) =>
    capability === "payment.register"
      ? canRegisterPayments((module) => isModuleEnabled(session.plan, module), session.permissions)
      : session.permissions.includes("dentistry:encounters:create");

  async function loadPractitioners(): Promise<Practitioner[]> {
    if (!branchId) return [];
    try {
      // Misma consulta (y caché) que usa el alta de cita.
      return await queryClient.ensureQueryData({
        queryKey: practitionerQueryKeys.list(branchId),
        queryFn: () => listPractitioners(branchId),
      });
    } catch {
      return [];
    }
  }

  async function runCommand(command: PendingCommand, patient: ResolvedPatient | null, current: number) {
    const handler = handlerFor(command.intent);
    if (!handler) return;
    const autoAssign = command.intent === "appointment.create" && !canChoosePractitioner;
    const slots = autoAssign ? { ...command.slots, practitionerName: null } : command.slots;
    const resolvePractitioner = PRACTITIONER_INTENTS.includes(command.intent) && slotText(slots, "practitionerName");
    const practitioners = (autoAssign && patient) || resolvePractitioner ? await loadPractitioners() : [];
    if (current !== sequence.current) return;
    const context: CommandContext = {
      navigate: (href) => router.push(href),
      allows,
      // Misma "hoy" que la agenda: la de la zona de la organización.
      today: () => todayIn(organizationTimeZone),
      openCreatePatient: modals.openCreatePatient,
      openCreateAppointment: modals.openCreateAppointment,
      findPractitioner: (spokenName) => matchPractitioner(spokenName, practitioners),
    };
    const outcome = handler.run(context, slots, patient);
    if (autoAssign && outcome.kind === "confirm") {
      outcome.draft.practitionerLabel = practitioners
        .find((practitioner) => practitioner.membershipId === session.context.membershipId)?.displayName;
    }
    applyOutcome(outcome, command.summary);
  }

  function applyOutcome(outcome: CommandOutcome, summary: string) {
    if (outcome.kind === "done") onClose();
    else if (outcome.kind === "agenda" || outcome.kind === "services" || outcome.kind === "treatment") setStep(outcome);
    else if (outcome.kind === "message") setStep({ kind: "message", message: outcome.message, summary, tone: "info" });
    else setStep({ kind: "confirm", summary, draft: outcome.draft, saving: false });
  }

  function openHelp() {
    sequence.current += 1;
    setStep({ kind: "help" });
    dialogRef.current?.scrollTo({ top: 0 });
  }

  function editOrder(value: string) {
    handleTextChange(value);
    dialogRef.current?.scrollTo({ top: 0 });
    requestAnimationFrame(() => inputRef.current?.focus());
  }

  async function submit(value = text) {
    const order = value.trim();
    if (!order || step.kind === "working") return;
    const current = ++sequence.current;
    const local = localCommand(order, commands);
    if (local === "help") {
      setText("");
      openHelp();
      return;
    }
    if (local === "forbidden") {
      setStep({ kind: "message", message: "Tu plan o tus permisos no permiten esta acción.", tone: "info" });
      return;
    }
    if (local) {
      if (local.href) {
        router.push(local.href);
        onClose();
      } else if (local.id === "appointment.create" || local.id === "patient.create" || local.id === "agenda.show" || local.id === "quotation.find" || local.id === "service.create") {
        await runCommand({ intent: local.id, slots: {}, summary: local.title }, null, current);
      }
      return;
    }
    setStep({ kind: "working", label: "Interpretando…" });
    let command: PendingCommand;
    try {
      const result = await interpret.mutateAsync(order.slice(0, MAX_COMMAND_LENGTH));
      if (current !== sequence.current) return;
      const handler = handlerFor(result.intent);
      if (!handler) {
        setStep({ kind: "unknown", summary: result.summary });
        return;
      }
      if (!commands.some(entry => entry.id === result.intent)) {
        setStep({ kind: "message", message: "Tu plan o tus permisos no permiten esta acción.", tone: "info" });
        return;
      }
      command = { intent: result.intent as CommandActionIntent, slots: result.slots ?? {}, summary: result.summary };
      if (handler.patient === "none") {
        await runCommand(command, null, current);
        return;
      }
    } catch (error) {
      if (current === sequence.current) setStep({ kind: "message", message: interpretErrorMessage(error, session.plan !== null), tone: "error" });
      return;
    }

    const criteria = patientCriteria(command.slots);
    if (criteria && command.intent === "quotation.prepare" && !commands.some(entry => entry.id === "patient.open")) {
      setStep({ kind: "message", message: COMMAND_MESSAGES.resolveForbidden, tone: "info" });
      return;
    }
    if (!criteria) {
      if (handlerFor(command.intent)?.patient === "required") {
        setStep({ kind: "message", message: COMMAND_MESSAGES.patientRequired, summary: command.summary, tone: "info" });
      } else {
        await runCommand(command, null, current);
      }
      return;
    }
    setStep({ kind: "working", label: "Buscando paciente…", summary: command.summary });
    try {
      const decision = decideCandidates(await resolve.mutateAsync(criteria));
      if (current !== sequence.current) return;
      if (decision.kind === "resolved") await runCommand(command, decision.patient, current);
      else if (decision.kind === "choose") {
        setStep({ kind: "choose", command, candidates: decision.candidates, hasMore: decision.hasMore, highlighted: 0 });
      } else {
        setStep({ kind: "not-found", command, message: patientNotFoundMessage(criteria.name, criteria.documentNumber) });
      }
    } catch (error) {
      if (current === sequence.current) {
        setStep({ kind: "message", message: resolveErrorMessage(error), summary: command.summary, tone: "error" });
      }
    }
  }

  /** Continúa la MISMA orden con el paciente elegido, sin volver a interpretar. */
  function choose(candidate: PatientCandidate) {
    if (step.kind !== "choose") return;
    const current = ++sequence.current;
    const { command } = step;
    setStep({ kind: "working", label: "Preparando…", summary: command.summary });
    void runCommand(command, candidateToPatient(candidate), current);
  }

  function createPatientFrom(command: PendingCommand) {
    if (modals.openCreatePatient(patientPrefillFromSlots(command.slots))) onClose();
    else setStep({ kind: "message", message: COMMAND_MESSAGES.createPatientForbidden, summary: command.summary, tone: "info" });
  }

  function continueWithoutPatient(command: PendingCommand) {
    const current = ++sequence.current;
    void runCommand(command, null, current);
  }

  async function confirmAppointment() {
    if (step.kind !== "confirm" || step.saving) return;
    const { draft } = step;
    const payload = buildAppointmentRequest(draft, branchId, timeZoneOf(branchId));
    if (!payload) {
      setStep({ ...step, error: COMMAND_MESSAGES.invalidSchedule });
      return;
    }
    const current = ++sequence.current;
    setStep({ ...step, saving: true, error: undefined });
    try {
      const appointment = await createAppointment.mutateAsync(payload);
      modals.notifyAppointmentCreated(appointment);
      onClose();
    } catch (error) {
      // 409 (solapamiento) o validación: el mensaje del backend junto a la tarjeta, que se conserva.
      if (current === sequence.current) {
        setStep({ ...step, saving: false, error: (error instanceof Error && error.message) || COMMAND_MESSAGES.appointmentFailed });
      }
    }
  }

  function editAppointment(draft: AppointmentDraft) {
    if (modals.openCreateAppointment(draftToPrefill(draft))) onClose();
    else if (step.kind === "confirm") setStep({ ...step, error: COMMAND_MESSAGES.createAppointmentForbidden });
  }

  function handleTextChange(value: string) {
    setText(value);
    // Un texto nuevo es una orden nueva: se descarta el resultado anterior.
    if (step.kind !== "idle" && !(step.kind === "confirm" && step.saving)) {
      sequence.current += 1;
      setStep({ kind: "idle" });
    }
  }

  function handleInputKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing) return;
    if (step.kind === "choose" && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      event.preventDefault();
      const delta = event.key === "ArrowDown" ? 1 : -1;
      const count = step.candidates.length;
      setStep({ ...step, highlighted: (step.highlighted + delta + count) % count });
      return;
    }
    if (event.key !== "Enter" || event.shiftKey) return;
    event.preventDefault();
    if (step.kind === "choose") choose(step.candidates[step.highlighted]);
    // En la tarjeta, guardar exige un clic en «Confirmar».
    else if (step.kind !== "confirm") void submit();
  }

  function handleDialogKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== "Tab" || !dialogRef.current) return;
    // El foco no sale de la paleta mientras está abierta.
    const focusable = Array.from(
      dialogRef.current.querySelectorAll<HTMLElement>("button:not([disabled]), textarea, input, [tabindex]:not([tabindex='-1'])"),
    );
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function handleBackdrop(event: MouseEvent<HTMLDivElement>) {
    if (event.target === event.currentTarget) onClose();
  }

  if (step.kind === "agenda") return <AgendaCommand command={step} close={onClose} />;
  if (step.kind === "treatment") {
    return <TreatmentCommand command={step} close={onClose} />;
  }
  if (step.kind === "services") {
    return <ServiceCommand command={step} close={onClose} />;
  }

  const summary = "summary" in step ? step.summary : step.kind === "choose" || step.kind === "not-found" ? step.command.summary : undefined;
  const activeOption = step.kind === "choose" ? `${listId}-${step.highlighted}` : undefined;

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label="Paleta de comandos"
      data-command-palette=""
      onKeyDown={handleDialogKeyDown}
      onMouseDown={handleBackdrop}
      className="fixed inset-0 z-[70] flex flex-col items-center overflow-y-auto bg-background/92 px-5 pb-10 pt-[calc(env(safe-area-inset-top,0px)+4rem)] backdrop-blur-xl backdrop-saturate-150 sm:px-8 md:pt-[10vh]"
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Cerrar paleta de comandos"
        className="absolute right-3 top-[calc(env(safe-area-inset-top,0px)+0.75rem)] flex size-10 items-center justify-center rounded-full text-2xl leading-none text-muted transition-colors hover:bg-[color-mix(in_oklab,var(--foreground)_8%,transparent)] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <Icon name="close" />
      </button>

      <div className="w-full max-w-3xl text-foreground">
        <div className="mb-5 flex items-center gap-2.5 text-sm font-medium">
          <span className="grid size-10 place-items-center rounded-2xl bg-[var(--primary-subtle)] text-primary">
            <Icon name="ant" size={24} />
          </span>
          Asistente Dentistry
        </div>
        {step.kind === "help" ? (
          <CommandHelp commands={commands} onExample={editOrder} onBack={() => editOrder(text)} />
        ) : (
          <>
            <div className="relative">
              {/* Campo real y con foco (el dictado del teclado del móvil escribe aquí); solo se ve el texto. */}
              <textarea
                ref={inputRef}
                id={inputId}
                aria-label="Escribe o dicta una orden"
                aria-describedby={hintId}
                aria-controls={step.kind === "choose" ? listId : undefined}
                aria-activedescendant={activeOption}
                autoFocus
                rows={1}
                maxLength={MAX_COMMAND_LENGTH}
                value={text}
                onChange={(event) => handleTextChange(event.target.value)}
                onKeyDown={handleInputKeyDown}
                placeholder="¿En qué puedo ayudarte?"
                enterKeyHint="send"
                autoCapitalize="sentences"
                autoComplete="off"
                className="block w-full resize-none border-0 bg-transparent p-0 pr-14 min-h-12 font-display text-2xl font-semibold leading-tight text-foreground caret-primary shadow-none outline-none [field-sizing:content] placeholder:font-medium placeholder:text-muted focus:outline-none focus:ring-0 sm:text-4xl md:text-5xl"
              />
              {step.kind !== "confirm" && step.kind !== "choose" && (
                <button type="button" aria-label="Enviar orden" disabled={!text.trim() || step.kind === "working"}
                  onClick={() => void submit()}
                  className="absolute right-0 top-0 grid size-11 place-items-center rounded-full bg-primary text-primary-foreground disabled:opacity-40">
                  <Icon name="forward" size={20} />
                </button>
              )}
            </div>
            <p id={hintId} className="mt-3 text-sm text-muted">
              Escribe o dicta una orden.{" "}
              <span className="hidden md:inline">Enter para enviar · Esc para cerrar · </span>
              Nada se guarda sin tu confirmación.
            </p>

            <section aria-live="polite" className="mt-6 flex flex-col gap-4">
              {step.kind === "idle" && !text.trim() && (
                <div className="flex flex-wrap gap-2">
                  {["agenda.show", "patients.list", "appointment.create", "quotation.new"].map(id => {
                    const entry = commands.find(command => command.id === id);
                    const shortcut = entry?.aliases?.[0];
                    if (!entry || !shortcut) return null;
                    return (
                      <button key={id} type="button" onClick={() => void submit(shortcut)}
                        className="ui-button ui-button--outline flex min-h-11 items-center gap-2 px-4 text-sm">
                        <Icon name={entry.icon} /> {entry.title}
                      </button>
                    );
                  })}
                </div>
              )}
              {summary && <p className="text-lg font-medium text-foreground/90">{summary}</p>}

              {step.kind === "working" && (
                <p className="flex items-center gap-2 text-base text-muted">
                  <span aria-hidden="true" className="size-4 animate-spin rounded-full border-2 border-muted/40 border-t-primary" />
                  {step.label}
                </p>
              )}

              {step.kind === "message" && (
                <p role={step.tone === "error" ? "alert" : undefined} className={`text-base ${step.tone === "error" ? "text-danger" : "text-foreground"}`}>
                  {step.message}
                </p>
              )}

              {(step.kind === "idle" || step.kind === "unknown" || step.kind === "message") && (
                <button type="button" onClick={openHelp}
                  className="flex min-h-12 w-fit items-center gap-2 rounded-full bg-[var(--primary-subtle)] px-4 text-sm font-semibold text-primary hover:brightness-95">
                  <Icon name="list" /> {HELP_LABEL} <Icon name="right" size={16} />
                </button>
              )}

              {step.kind === "choose" && (
                <div className="flex flex-col gap-2">
                  <p className="text-sm text-muted">¿A qué paciente te refieres? Usa ↑/↓ y Enter, o tócalo.</p>
                  <ul id={listId} role="listbox" aria-label="Pacientes encontrados" className="flex flex-col gap-1.5">
                    {step.candidates.map((candidate, index) => (
                      <li
                        key={candidate.id}
                        id={`${listId}-${index}`}
                        role="option"
                        aria-selected={index === step.highlighted}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => choose(candidate)}
                        className={`cursor-pointer rounded-xl border px-4 py-3 transition-colors ${
                          index === step.highlighted ? "border-primary/60 bg-primary-subtle" : "border-border bg-surface hover:border-primary/30"
                        }`}
                      >
                        <span className="block text-base font-semibold text-foreground">{candidateFullName(candidate)}</span>
                        <span className="block text-sm text-muted">{candidateDetail(candidate)}</span>
                      </li>
                    ))}
                  </ul>
                  {step.hasMore && <p className="text-sm text-muted">{COMMAND_MESSAGES.moreCandidates}</p>}
                </div>
              )}

              {step.kind === "not-found" && (
                <div className="flex flex-col gap-3">
                  <p className="text-base text-foreground">{step.message}</p>
                  <div className="flex flex-wrap gap-2">
                    {canCreatePatient && (
                      <Button type="button" variant="primary" className={ACTION_BUTTON} onClick={() => createPatientFrom(step.command)}>
                        Crear paciente
                      </Button>
                    )}
                    {step.command.intent === "appointment.create" && (
                      <Button type="button" variant="outline" className={ACTION_BUTTON} onClick={() => continueWithoutPatient(step.command)}>
                        Agendar eligiendo paciente
                      </Button>
                    )}
                  </div>
                </div>
              )}

              {step.kind === "confirm" && (
                <AppointmentConfirmCard
                  draft={step.draft}
                  saving={step.saving}
                  error={step.error}
                  onConfirm={() => void confirmAppointment()}
                  onEdit={() => editAppointment(step.draft)}
                  onDiscard={onClose}
                />
              )}
            </section>
          </>
        )}
      </div>
    </div>
  );
}

function AppointmentConfirmCard({
  draft,
  saving,
  error,
  onConfirm,
  onEdit,
  onDiscard,
}: {
  draft: AppointmentDraft;
  saving: boolean;
  error?: string;
  onConfirm: () => void;
  onEdit: () => void;
  onDiscard: () => void;
}) {
  const practitioner = draft.practitionerLabel
    ? draft.practitionerLabel
    : draft.unmatchedPractitionerName
      ? `Por asignar (no identifiqué a «${draft.unmatchedPractitionerName}»)`
      : "Por asignar";
  const rows: [string, string][] = [
    ["Paciente", draft.documentNumberMasked ? `${draft.patientLabel} · CI ${draft.documentNumberMasked}` : draft.patientLabel],
    ["Fecha", civilDateLabel(draft.date)],
    ["Hora", `${draft.time} – ${draft.endTime}`],
    ["Profesional", practitioner],
    ["Motivo", draft.reason ?? "—"],
  ];
  return (
    <div className="rounded-2xl border border-border bg-surface p-5 shadow-sm">
      <h2 className="text-base font-semibold text-foreground">Nueva cita</h2>
      <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted">{label}</dt>
            <dd className="font-medium text-foreground">{value}</dd>
          </div>
        ))}
      </dl>
      {error && (
        <p role="alert" className="mt-4 rounded-xl border border-danger/30 bg-danger-subtle px-3 py-2 text-sm text-danger">
          {error}
        </p>
      )}
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" className={ACTION_BUTTON} onClick={onDiscard} disabled={saving}>
          Descartar
        </Button>
        <Button type="button" variant="outline" className={ACTION_BUTTON} onClick={onEdit} disabled={saving}>
          Editar…
        </Button>
        <Button type="button" variant="primary" className={ACTION_BUTTON} onClick={onConfirm} disabled={saving}>
          {saving ? "Agendando…" : "Confirmar"}
        </Button>
      </div>
    </div>
  );
}
