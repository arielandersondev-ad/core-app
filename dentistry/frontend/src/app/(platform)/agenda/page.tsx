import { redirect } from "next/navigation";
import Agenda from "@/modules/clinic/views/Agenda";
import { parseAgendaSearchParams } from "@/modules/clinic/views/agenda/agenda-url";

type AgendaSearchParams = {
  citaId?: string | string[];
  patientId?: string | string[];
  date?: string | string[];
  practitioner?: string | string[];
};

const first = (value?: string | string[]) => (Array.isArray(value) ? value[0] : value) || undefined;

// `?citaId=` abre el detalle de la cita en la agenda; `?patientId=` (enlaces
// antiguos al perfil dentro de la agenda) lleva a la ficha real del paciente.
// `?date=YYYY-MM-DD&practitioner=<membershipId>` abre ese día y profesional
// (los valores inválidos se ignoran).
export default async function AgendaPage({
  searchParams,
}: {
  searchParams: Promise<AgendaSearchParams>;
}) {
  const params = await searchParams;
  const citaId = first(params.citaId);
  const patientId = first(params.patientId);
  if (!citaId && patientId) redirect(`/patients/${encodeURIComponent(patientId)}`);
  const { date, practitionerMembershipId } = parseAgendaSearchParams(params);

  return (
    <div className="flex flex-col h-full">
      <div className="flex-1 overflow-y-auto">
        <Agenda
          key={`${citaId ?? "agenda"}|${date ?? ""}|${practitionerMembershipId ?? ""}`}
          initialCitaId={citaId}
          initialDate={date}
          initialPractitionerMembershipId={practitionerMembershipId}
        />
      </div>
    </div>
  );
}
