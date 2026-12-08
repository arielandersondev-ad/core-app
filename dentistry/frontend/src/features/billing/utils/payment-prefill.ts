import type { PaymentMethod, Treatment } from "@/features/billing/types/billing";
import { paymentMethodLabels } from "@/features/billing/utils/forms";
import { MAX_MINOR } from "@/features/billing/utils/money";
import { collectableTreatments } from "@/features/billing/utils/wallet";

/**
 * Abono precargado (HAG-153): la paleta de comandos lleva a la cuenta del
 * paciente con `?collect=1&amountMinor=…&method=…` y la cuenta abre su propio
 * formulario de abono con esos datos. Nada se registra hasta pulsar «Registrar pago».
 */
export type PaymentPrefill = { amountMinor?: number; method?: PaymentMethod };

export const PAYMENT_PREFILL_PARAMS = { collect: "collect", amountMinor: "amountMinor", method: "method" } as const;

type SearchParamValue = string | string[] | undefined;

const first = (value: SearchParamValue) => (Array.isArray(value) ? value[0] : value);

/** Importe entero en unidades menores dentro del rango del backend, o undefined. */
export function normalizeAmountMinor(value: unknown): number | undefined {
  const amount = typeof value === "string" && /^\d+$/.test(value.trim()) ? Number(value.trim()) : value;
  return typeof amount === "number" && Number.isSafeInteger(amount) && amount >= 1 && amount <= MAX_MINOR
    ? amount
    : undefined;
}

/** Medio de pago que acepta el módulo de cobros ("cash" → "CASH"), o undefined. */
export function normalizePaymentMethod(value: unknown): PaymentMethod | undefined {
  if (typeof value !== "string") return undefined;
  const upper = value.trim().toUpperCase();
  return Object.hasOwn(paymentMethodLabels, upper) ? (upper as PaymentMethod) : undefined;
}

/** Cuenta del paciente con el abono precargado; solo se incluyen valores válidos. */
export function registerPaymentHref(patientId: string, prefill: PaymentPrefill): string {
  const params = new URLSearchParams({ [PAYMENT_PREFILL_PARAMS.collect]: "1" });
  const amountMinor = normalizeAmountMinor(prefill.amountMinor);
  const method = normalizePaymentMethod(prefill.method);
  if (amountMinor) params.set(PAYMENT_PREFILL_PARAMS.amountMinor, String(amountMinor));
  if (method) params.set(PAYMENT_PREFILL_PARAMS.method, method);
  return `/patients/${encodeURIComponent(patientId)}/account?${params.toString()}`;
}

/** `searchParams` de la cuenta → abono precargado; null si no se pidió abrir el abono. */
export function parsePaymentPrefill(searchParams: Record<string, SearchParamValue>): PaymentPrefill | null {
  if (first(searchParams[PAYMENT_PREFILL_PARAMS.collect]) !== "1") return null;
  const amountMinor = normalizeAmountMinor(first(searchParams[PAYMENT_PREFILL_PARAMS.amountMinor]));
  const method = normalizePaymentMethod(first(searchParams[PAYMENT_PREFILL_PARAMS.method]));
  return { ...(amountMinor ? { amountMinor } : {}), ...(method ? { method } : {}) };
}

/** Mismo criterio que «Registrar abono» en la ficha: módulos de cobros y tratamientos y sus permisos. */
export function canRegisterPayments(
  isModuleEnabled: (module: "payments" | "treatments") => boolean,
  permissions: readonly string[],
): boolean {
  return (
    isModuleEnabled("payments") &&
    isModuleEnabled("treatments") &&
    permissions.includes("dentistry:payments:create") &&
    permissions.includes("dentistry:treatments:read")
  );
}

export type PrefilledPaymentTarget =
  | { kind: "open"; treatment: Treatment }
  | { kind: "choose" }
  | { kind: "none" }
  | { kind: "forbidden" };

/** Con un solo tratamiento con saldo se abre su abono; con varios el usuario elige; sin ninguno se avisa. */
export function prefilledPaymentTarget(treatments: Treatment[], canCollect: boolean): PrefilledPaymentTarget {
  if (!canCollect) return { kind: "forbidden" };
  const collectable = collectableTreatments(treatments);
  if (collectable.length === 1) return { kind: "open", treatment: collectable[0] };
  return collectable.length > 1 ? { kind: "choose" } : { kind: "none" };
}

export const PAYMENT_PREFILL_MESSAGES = {
  choose: "Elige el tratamiento con «Registrar abono»: el importe y el medio dictados se precargarán.",
  none: "Este paciente no tiene tratamientos con saldo pendiente donde registrar el abono.",
  forbidden: "No tienes permiso para registrar pagos.",
} as const;
