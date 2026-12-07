import { UnderConstruction } from "@/shared/components/under-construction/UnderConstruction";

export default function ServicesPage() {
  return (
    <UnderConstruction
      module="Servicios"
      description="El catálogo de tratamientos y precios de tu clínica."
      upcoming={[
        "Catálogo de servicios con precio y duración",
        "Servicios sugeridos al agendar una cita",
        "Precios de referencia al registrar procedimientos",
      ]}
    />
  );
}
