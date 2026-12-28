import { OdontogramPage } from "@/features/odontogram/odontogram-page";

export default async function PatientOdontogramRoute({ params, searchParams }: {
  params: Promise<{ patientId: string }>;
  searchParams: Promise<{ encounterId?: string; tooth?: string; mode?: string }>;
}) {
  const { patientId } = await params;
  const { encounterId, tooth, mode } = await searchParams;
  const clinicalEncounterId = typeof encounterId === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(encounterId) ? encounterId : undefined;
  return <OdontogramPage key={patientId} patientId={patientId} clinicalEncounterId={clinicalEncounterId}
    requestedTooth={typeof tooth === "string" ? tooth : undefined}
    mode={mode === "history" || mode === "finding" ? mode : undefined} />;
}
