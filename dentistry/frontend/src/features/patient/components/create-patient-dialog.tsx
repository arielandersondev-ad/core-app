"use client";

import { ResponsiveModal, Icons } from "@/shared/components/ui";
import { PatientForm } from "@/features/patient/components/forms/patient-form";
import { useCreatePatient } from "@/features/patient/hooks/use-create-patient";
import type { CreatePatientRequest, PatientDto } from "@/features/patient/types/patient";
import type { PatientPrefill } from "@/features/patient/types/patient-form";

type Props = {
  onClose: () => void;
  onCreated: (patient: PatientDto) => void;
  /** Datos con los que se abre el alta; se aplican al montar el diálogo. */
  initialValues?: PatientPrefill;
};

export function CreatePatientDialog({ onClose, onCreated, initialValues }: Props) {
  const mutation = useCreatePatient();
  const handleClose = () => { if (!mutation.isPending) onClose(); };

  async function handleCreate(values: CreatePatientRequest) {
    try {
      const patient = await mutation.mutateAsync(values);
      onCreated(patient);
      onClose();
    } catch {
      // The mutation exposes the error; keep the form mounted with its values.
    }
  }

  return (
    <ResponsiveModal
      open
      onClose={handleClose}
      title="Nuevo paciente"
      description="Registra los datos personales y de contacto del paciente."
      icon={Icons.users}
      breakpoint={768}
      snapPoint="auto"
      maxWidth="max-w-2xl"
    >
      <PatientForm onSubmit={handleCreate} onCancel={handleClose} isSubmitting={mutation.isPending} error={mutation.error} initialValues={initialValues} />
    </ResponsiveModal>
  );
}
