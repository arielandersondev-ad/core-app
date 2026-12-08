import { maskTrailing } from '../../application/patient-resolution.js';
import type { Patient } from '../../domain/entities/patient.entity.js';

/** Candidato de `GET /patients/resolve`: nunca expone documento ni teléfono completos. */
export class PatientCandidateDto {
  id: string;
  firstName: string;
  lastName: string;
  documentNumberMasked: string | null;
  birthDate: string | null;
  phoneMasked: string | null;

  static fromEntity(patient: Patient): PatientCandidateDto {
    const dto = new PatientCandidateDto();
    dto.id = patient.id;
    dto.firstName = patient.firstName;
    dto.lastName = patient.lastName;
    dto.documentNumberMasked = maskTrailing(patient.documentNumber);
    dto.birthDate = patient.birthDate?.toISOString().slice(0, 10) ?? null;
    dto.phoneMasked = maskTrailing(patient.phone);
    return dto;
  }
}

export type ResolvePatientsResponse = {
  candidates: PatientCandidateDto[];
  hasMore: boolean;
};
