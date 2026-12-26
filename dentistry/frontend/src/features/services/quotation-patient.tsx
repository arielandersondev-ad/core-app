"use client";

import { useState } from "react";
import { usePatients } from "@/features/patient/hooks/use-patients";
import { Combobox, type ComboboxOption } from "@/shared/components/ui";

type Props = {
  patient: ComboboxOption | null;
  onChange: (value: ComboboxOption | null) => void;
  required?: boolean;
};

export function QuotationPatient({ patient, onChange, required }: Props) {
  const [search, setSearch] = useState("");
  const patients = usePatients({ search: search.trim() || undefined, pageSize: 20 });
  const options: ComboboxOption[] = (patients.data?.items ?? []).map((row) => ({
    value: row.id,
    label: row.fullName,
    description: row.documentNumber ?? row.phone ?? undefined,
  }));
  if (patient && !options.some((row) => row.value === patient.value)) options.unshift(patient);
  return (
    <Combobox
      id="patient"
      label={required ? "Paciente" : "Paciente (opcional)"}
      placeholder="Buscar paciente"
      options={required ? options : [{ value: "", label: "Sin paciente" }, ...options]}
      loading={patients.isFetching}
      error={patients.isError ? "No se pudo consultar pacientes." : undefined}
      value={patient?.value ?? ""}
      onSearchChange={setSearch}
      onChange={(value) => {
        onChange(options.find((row) => row.value === value) ?? null);
        setSearch("");
      }}
    />
  );
}
