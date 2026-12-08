import { PatientAccountPage } from "@/features/billing/components/patient-account-page";
import { parsePaymentPrefill } from "@/features/billing/utils/payment-prefill";

export default async function PatientAccountRoute({
  params,
  searchParams,
}: {
  params: Promise<{ patientId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { patientId } = await params;
  // `?collect=1&amountMinor=…&method=…` (paleta de comandos) abre el abono precargado.
  return <PatientAccountPage patientId={patientId} paymentPrefill={parsePaymentPrefill(await searchParams)} />;
}
