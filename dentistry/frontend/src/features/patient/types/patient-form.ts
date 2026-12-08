import type { z } from "zod";
import type { createPatientSchema } from "@/features/patient/schemas/create-patient.schema";
import type { PatientDto } from "@/features/patient/types/patient";

export type PatientFormValues = z.input<typeof createPatientSchema>;

export const initialPatientValues: PatientFormValues = {
  firstName: "", lastName: "", phone: "", email: "", birthDate: "", sex: "",
  documentType: "", documentNumber: "", address: "", notes: "",
};

export function patientToFormValues(patient: PatientDto): PatientFormValues {
  return {
    firstName: patient.firstName,
    lastName: patient.lastName,
    phone: patient.phone ?? "",
    email: patient.email ?? "",
    birthDate: patient.birthDate?.slice(0, 10) ?? "",
    sex: patient.sex ?? "",
    documentType: patient.documentType ?? "",
    documentNumber: patient.documentNumber ?? "",
    address: patient.address ?? "",
    notes: patient.notes ?? "",
  };
}

/** Campos del alta que se pueden traer rellenados desde otra pantalla. */
export type PatientPrefillField = "firstName" | "lastName" | "documentType" | "documentNumber" | "phone" | "email" | "birthDate";
export type PatientPrefill = { [K in PatientPrefillField]?: string | null };

const PATIENT_PREFILL_FIELDS: readonly PatientPrefillField[] = [
  "firstName", "lastName", "documentType", "documentNumber", "phone", "email", "birthDate",
];

/** Valores iniciales del alta: los vacíos del formulario más lo indicado (recortado) en `prefill`. */
export function patientPrefillToFormValues(prefill?: PatientPrefill): PatientFormValues {
  const values: PatientFormValues = { ...initialPatientValues };
  for (const field of PATIENT_PREFILL_FIELDS) {
    const value = prefill?.[field]?.trim();
    if (value) values[field] = value;
  }
  return values;
}
