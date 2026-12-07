import { redirect } from "next/navigation";
import Agenda from "@/modules/clinic/views/Agenda";

type AgendaSearchParams = { citaId?: string | string[]; patientId?: string | string[] };

const first = (value?: string | string[]) => (Array.isArray(value) ? value[0] : value) || undefined;

// `?citaId=` abre el detalle de la cita en la agenda; `?patientId=` (enlaces
// antiguos al perfil dentro de la agenda) lleva a la ficha real del paciente.
export default async function AgendaPage({
  searchParams,
}: {
  searchParams: Promise<AgendaSearchParams>;
}) {
  const params = await searchParams;
  const citaId = first(params.citaId);
  const patientId = first(params.patientId);
  if (!citaId && patientId) redirect(`/patients/${encodeURIComponent(patientId)}`);

  return (
    <div className="flex flex-col h-full">
      <div className="flex-1 overflow-y-auto">
        <Agenda key={citaId ?? "agenda"} initialCitaId={citaId} />
      </div>
    </div>
  );
}
