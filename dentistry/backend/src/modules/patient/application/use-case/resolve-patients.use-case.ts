import { HttpStatus, Injectable } from '@nestjs/common';
import { CodedHttpException } from '../../../../common/presentation/http/coded-http-exception.js';
import type { Patient } from '../../domain/entities/patient.entity.js';
import { PatientRepository } from '../../domain/repositories/patient.repository.js';
import {
  nameTokens,
  normalizeDocumentNumber,
  RESOLVE_CANDIDATE_LIMIT,
} from '../patient-resolution.js';

export type ResolvePatientsInput = {
  organizationId: string;
  name?: string;
  documentNumber?: string;
};

export type ResolvePatientsResult = { patients: Patient[]; hasMore: boolean };

/**
 * Busca pacientes vigentes por nombre (todas las palabras, sin distinguir
 * mayúsculas ni tildes) y/o documento (solo letras y dígitos, exacto).
 */
@Injectable()
export class ResolvePatientsUseCase {
  constructor(private readonly patientRepository: PatientRepository) {}

  async execute(input: ResolvePatientsInput): Promise<ResolvePatientsResult> {
    const tokens = nameTokens(input.name);
    const documentNumber = normalizeDocumentNumber(input.documentNumber) || null;
    if (tokens.length === 0 && documentNumber === null) {
      throw new CodedHttpException(
        HttpStatus.BAD_REQUEST,
        'RESOLVE_CRITERIA_REQUIRED',
        'Indica un nombre (al menos 2 letras) o un número de documento.',
      );
    }
    const rows = await this.patientRepository.resolveCandidates({
      organizationId: input.organizationId,
      nameTokens: tokens,
      documentNumber,
      limit: RESOLVE_CANDIDATE_LIMIT + 1,
    });
    return {
      patients: rows.slice(0, RESOLVE_CANDIDATE_LIMIT),
      hasMore: rows.length > RESOLVE_CANDIDATE_LIMIT,
    };
  }
}
