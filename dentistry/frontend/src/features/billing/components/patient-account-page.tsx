"use client";

import { Skeleton } from "@app/ui/skeleton";
import { Icon } from "@app/ui/icons";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { PatientContextBoundary } from "@/features/clinical-encounter/components/patient-context-boundary";
import { PatientTabs } from "@/features/patient/components/patient-tabs";
import { QuotationDetail } from "@/features/services/quotation-history";
import { TreatmentPlan } from "./treatment-plan";
import { TreatmentModal } from "@/features/billing/components/treatment-modal";
import { TreatmentPaymentDialog } from "@/features/billing/components/treatment-payment-dialog";
import { VoidPaymentModal } from "@/features/billing/components/void-payment-modal";
import { useTreatmentAccount, useTreatments } from "@/features/billing/hooks/use-billing";
import type { AccountMovement, Payment, Treatment } from "@/features/billing/types/billing";
import { memberLabel } from "@/features/billing/utils/authors";
import {
  paymentMethodLabels,
  treatmentAcceptsPayments,
  treatmentStatusLabels,
} from "@/features/billing/utils/forms";
import {
  PAYMENT_PREFILL_MESSAGES,
  prefilledPaymentTarget,
  type PaymentPrefill,
} from "@/features/billing/utils/payment-prefill";
import { useAuthenticatedSession } from "@/infrastructure/auth/authenticated-session";
import { PageContainer, PageHeader } from "@/shared/components/layout";
import { Badge, Button, StatusMessage } from "@/shared/components/ui";
import { formatMinorCurrency } from "@/shared/utils/formatters";
import { isModuleEnabled } from "@/shared/plan/plan-access";
import { useTimeZone } from "@/shared/time/use-time-zone";

function money(amountMinor: number | null, currency: string | null): string {
  return amountMinor === null || currency === null ? "—" : formatMinorCurrency(amountMinor, currency);
}

/** Fecha y hora del movimiento en la zona de la sucursal donde se registró. */
function formatPaidAt(value: string, timeZone: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat("es", { dateStyle: "medium", timeStyle: "short", timeZone }).format(date);
}

function Figure({ label, value, emphasis = false }: { label: string; value: string; emphasis?: boolean }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className={`text-sm ${emphasis ? "font-semibold text-foreground" : "text-foreground"}`}>{value}</dd>
    </div>
  );
}

function MovementRow({
  movement,
  currency,
  canVoid,
  onVoid,
}: {
  movement: AccountMovement;
  currency: string | null;
  canVoid: boolean;
  onVoid: (payment: Payment) => void;
}) {
  const voided = movement.status === "VOIDED";
  const timeZone = useTimeZone(movement.branchId);
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 border-t border-border py-3 first:border-t-0">
      <div className="min-w-0">
        <p className={`text-sm font-medium ${voided ? "text-muted line-through" : "text-foreground"}`}>
          {formatMinorCurrency(movement.amountMinor, movement.currency)}
          <span className="ml-2 font-normal text-muted">{paymentMethodLabels[movement.paymentMethod]}</span>
        </p>
        <p className="text-xs text-muted">
          {formatPaidAt(movement.paidAt, timeZone)}
          {movement.clinicalEncounterId ? " · abono de una atención" : " · abono al tratamiento"}
          {movement.reference ? ` · ${movement.reference}` : ""}
        </p>
        <p className="text-xs text-muted">Registrado por {memberLabel(movement.receivedBy)}</p>
        {voided && (
          <p className="text-xs text-muted">
            Anulado por {memberLabel(movement.voidedBy)}
            {movement.voidedAt ? ` el ${formatPaidAt(movement.voidedAt, timeZone)}` : ""}
            {movement.voidReason ? `: ${movement.voidReason}` : ""}
          </p>
        )}
      </div>
      <div className="flex items-center gap-3">
        {voided ? (
          <Badge variant="neutral" size="sm">Anulado</Badge>
        ) : (
          <>
            <span className="text-xs text-muted">Saldo: {money(movement.runningBalanceMinor, currency)}</span>
            {canVoid && (
              <Button variant="outline" size="sm" onClick={() => onVoid(movement)}>
                Anular
              </Button>
            )}
          </>
        )}
      </div>
    </li>
  );
}

function Movements({
  patientId,
  treatment,
  canVoid,
  onVoid,
}: {
  patientId: string;
  treatment: Treatment;
  canVoid: boolean;
  onVoid: (payment: Payment) => void;
}) {
  const account = useTreatmentAccount(patientId, treatment.id);
  if (account.isPending) return <Skeleton layout="card" message="Cargando movimientos…" />;
  if (account.isError) {
    return (
      <p role="alert" className="py-3 text-sm text-danger">
        No se pudo cargar el estado de cuenta.{" "}
        <button type="button" className="underline" onClick={() => void account.refetch()}>
          Reintentar
        </button>
      </p>
    );
  }
  if (account.data.movements.length === 0) {
    return <p className="py-3 text-sm text-muted">Todavía no hay pagos registrados.</p>;
  }
  return (
    <ul>
      {account.data.movements.map((movement) => (
        <MovementRow
          key={movement.id}
          movement={movement}
          currency={treatment.currency}
          canVoid={canVoid}
          onVoid={onVoid}
        />
      ))}
    </ul>
  );
}

function TreatmentCard({
  patientId,
  treatment,
  canCollect,
  canVoid,
  onCollect,
  onVoid,
}: {
  patientId: string;
  treatment: Treatment;
  canCollect: boolean;
  canVoid: boolean;
  onCollect: (treatment: Treatment) => void;
  onVoid: (payment: Payment) => void;
}) {
  const [open, setOpen] = useState(false);
  const [showPlan, setShowPlan] = useState(false);
  const [showQuote, setShowQuote] = useState(false);
  const session = useAuthenticatedSession();
  const quotationId = isModuleEnabled(session.plan, "services") && session.permissions.includes("dentistry:quotations:read")
    ? treatment.quotationId : null;
  const hasBudget = treatment.agreedPriceMinor !== null && treatment.currency !== null;
  const collectable =
    canCollect && hasBudget && treatmentAcceptsPayments(treatment.status) && (treatment.balanceMinor ?? 0) > 0;

  return (
    <li className="ui-surface px-5 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="workspace-heading">
            {treatment.title ?? "Tratamiento sin nombre"}
          </h3>
          <Badge variant={treatment.status === "COMPLETED" ? "success" : "primary"} size="sm">
            {treatmentStatusLabels[treatment.status]}
          </Badge>
        </div>
        <div className="flex flex-wrap gap-2">
          {quotationId && (
            <Button variant="outline" size="sm" onClick={() => setShowQuote(true)}>
              <Icon name="quote" /> Ver servicios cotizados
            </Button>
          )}
          {quotationId && (
            <Button variant="outline" size="sm" aria-expanded={showPlan} onClick={() => setShowPlan(!showPlan)}>
              {showPlan ? "Ocultar plan clínico" : "Plan clínico"}
            </Button>
          )}
          {collectable && (
            <Button variant="primary" size="sm" leftIcon={<Icon name="pay" />} onClick={() => onCollect(treatment)}>
              Registrar abono
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={() => setOpen((current) => !current)} aria-expanded={open}>
            {open ? "Ocultar movimientos" : "Ver movimientos"}
          </Button>
        </div>
      </div>
      {hasBudget ? (
        <dl className="mt-3 grid grid-cols-3 gap-4">
          <Figure label="Presupuesto" value={money(treatment.agreedPriceMinor, treatment.currency)} />
          <Figure label="Cobrado" value={money(treatment.paidMinor, treatment.currency)} />
          <Figure label="Saldo" value={money(treatment.balanceMinor, treatment.currency)} emphasis />
        </dl>
      ) : (
        <p className="mt-3 text-sm text-muted">Sin presupuesto definido: aún no admite abonos.</p>
      )}
      {showPlan && quotationId && (
        <TreatmentPlan patientId={patientId} treatment={treatment} quotationId={quotationId} />
      )}
      {showQuote && quotationId && <QuotationDetail id={quotationId} close={() => setShowQuote(false)} />}
      {open && <Movements patientId={patientId} treatment={treatment} canVoid={canVoid} onVoid={onVoid} />}
    </li>
  );
}

function PatientAccount({
  patientId,
  patientName,
  paymentPrefill,
}: {
  patientId: string;
  patientName: string;
  paymentPrefill: PaymentPrefill | null;
}) {
  const session = useAuthenticatedSession();
  const router = useRouter();
  const can = (permission: string) => session.permissions.includes(permission);
  const treatmentsEnabled = isModuleEnabled(session.plan, "treatments") && can("dentistry:treatments:read");
  const paymentsEnabled = isModuleEnabled(session.plan, "payments");
  const canCollect = paymentsEnabled && can("dentistry:payments:create");

  const treatments = useTreatments(patientId, treatmentsEnabled);

  const [creating, setCreating] = useState(false);
  const [collecting, setCollecting] = useState<Treatment | null>(null);
  const [voiding, setVoiding] = useState<Payment | null>(null);
  const [notice, setNotice] = useState("");

  // Abono pedido desde la paleta (`?collect=1…`, HAG-153): se guarda hasta que
  // carguen los tratamientos y entonces abre el formulario de siempre, precargado.
  const prefillKey = paymentPrefill ? JSON.stringify(paymentPrefill) : null;
  const [seenPrefillKey, setSeenPrefillKey] = useState<string | null>(null);
  const [pendingPrefill, setPendingPrefill] = useState<PaymentPrefill | null>(null);
  const [collectPrefill, setCollectPrefill] = useState<PaymentPrefill | undefined>(undefined);
  const [prefillHint, setPrefillHint] = useState("");
  if (prefillKey !== seenPrefillKey) {
    setSeenPrefillKey(prefillKey);
    if (paymentPrefill) setPendingPrefill(paymentPrefill);
  }
  if (pendingPrefill && (!treatmentsEnabled || !treatments.isPending)) {
    setPendingPrefill(null);
    // Sin tratamientos visibles la página ya explica por qué; no se abre nada.
    if (treatmentsEnabled && treatments.isSuccess) {
      const target = prefilledPaymentTarget(treatments.data.items, canCollect);
      setCollectPrefill(target.kind === "open" || target.kind === "choose" ? pendingPrefill : undefined);
      setPrefillHint(target.kind === "open" ? "" : PAYMENT_PREFILL_MESSAGES[target.kind]);
      if (target.kind === "open") setCollecting(target.treatment);
    }
  }
  // La URL vuelve a la cuenta sin parámetros: recargar no reabre el abono.
  useEffect(() => {
    if (prefillKey) router.replace(`/patients/${encodeURIComponent(patientId)}/account`, { scroll: false });
  }, [prefillKey, patientId, router]);

  const closeCollecting = () => {
    setCollecting(null);
    setCollectPrefill(undefined);
    setPrefillHint("");
  };

  return (
    <PageContainer>
      <div className="mb-4 text-sm">
        <Link href={`/patients/${encodeURIComponent(patientId)}`} className="text-primary hover:underline">
          <Icon name="back" /> Volver al paciente
        </Link>
      </div>
      <PageHeader
        title="Cuenta del paciente"
        description={`Presupuestos, abonos y saldos de ${patientName}`}
        breadcrumbs={[
          { label: "Pacientes", href: "/patients" },
          { label: patientName, href: `/patients/${encodeURIComponent(patientId)}` },
          { label: "Cuenta" },
        ]}
        action={
          treatmentsEnabled && can("dentistry:treatments:create") ? (
            <Button variant="primary" leftIcon={<Icon name="notes" />} onClick={() => setCreating(true)}>
              Nuevo tratamiento
            </Button>
          ) : undefined
        }
      />
      <PatientTabs patientId={patientId} active="account" />
      {notice && <p role="status" className="my-4 rounded-lg bg-success-subtle px-4 py-3 text-sm text-success">{notice}</p>}
      {prefillHint && <p role="status" className="my-4 rounded-lg border border-border bg-surface px-4 py-3 text-sm text-foreground">{prefillHint}</p>}

      {!treatmentsEnabled ? (
        <StatusMessage
          variant="info"
          message="La cuenta del paciente no está disponible."
          description="Requiere el módulo de tratamientos en el plan y permiso para consultarlos."
        />
      ) : treatments.isPending ? (
        <Skeleton layout="card" message="Cargando tratamientos…" />
      ) : treatments.isError ? (
        <StatusMessage
          variant="error"
          message="No se pudieron cargar los tratamientos."
          action={<Button variant="outline" onClick={() => void treatments.refetch()}>Reintentar</Button>}
        />
      ) : treatments.data.items.length === 0 ? (
        <StatusMessage
          variant="info"
          message="Este paciente aún no tiene tratamientos."
          description="Crea uno con su presupuesto para registrar el anticipo y los abonos."
        />
      ) : (
        <ul className="space-y-3">
          {treatments.data.items.map((treatment) => (
            <TreatmentCard
              key={treatment.id}
              patientId={patientId}
              treatment={treatment}
              canCollect={canCollect}
              canVoid={paymentsEnabled && can("dentistry:payments:void")}
              onCollect={setCollecting}
              onVoid={setVoiding}
            />
          ))}
        </ul>
      )}

      {creating && (
        <TreatmentModal
          patientId={patientId}
          onClose={() => setCreating(false)}
          onCreated={(treatment) => {
            setCreating(false);
            setNotice(`Tratamiento «${treatment.title ?? "sin nombre"}» creado.`);
          }}
        />
      )}
      {collecting && (
        <TreatmentPaymentDialog
          patientId={patientId}
          treatment={collecting}
          prefill={collectPrefill}
          onClose={closeCollecting}
          onRegistered={(payment) => {
            closeCollecting();
            setNotice(`Abono de ${formatMinorCurrency(payment.amountMinor, payment.currency)} registrado.`);
          }}
        />
      )}
      {voiding && (
        <VoidPaymentModal
          patientId={patientId}
          payment={voiding}
          onClose={() => setVoiding(null)}
          onVoided={() => {
            setVoiding(null);
            setNotice("Pago anulado: el importe volvió al saldo.");
          }}
        />
      )}
    </PageContainer>
  );
}

export function PatientAccountPage({
  patientId,
  paymentPrefill = null,
}: {
  patientId: string;
  /** `?collect=1&amountMinor=…&method=…` ya validados por la ruta. */
  paymentPrefill?: PaymentPrefill | null;
}) {
  return (
    <PatientContextBoundary patientId={patientId}>
      {(patient) => <PatientAccount patientId={patientId} patientName={patient.fullName} paymentPrefill={paymentPrefill} />}
    </PatientContextBoundary>
  );
}
