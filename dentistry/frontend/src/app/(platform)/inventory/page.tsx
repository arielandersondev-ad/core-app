import { UnderConstruction } from "@/shared/components/under-construction/UnderConstruction";

export default function InventoryPage() {
  return (
    <UnderConstruction
      module="Inventario"
      description="El control de insumos y materiales de tu clínica."
      upcoming={[
        "Existencias de insumos por sucursal",
        "Entradas y salidas de materiales",
        "Avisos de stock bajo",
      ]}
    />
  );
}
