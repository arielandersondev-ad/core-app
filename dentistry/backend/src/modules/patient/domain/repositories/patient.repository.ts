import type { Patient } from '../entities/patient.entity.js';
import type {
  PaginatedResult,
  PaginationInput,
} from '../../../../common/pagination/pagination.js';

export type PatientCreateData = Omit<Patient, 'id' | 'createdAt' | 'updatedAt'>;

export type FindPatientsFilters = {
  organizationId: string;
  search?: string;
  status?: Patient['status'];
  /** Fechas civiles (UTC-midnight) interpretadas en la zona de la organización. */
  createdFrom?: Date;
  createdTo?: Date;
} & Partial<PaginationInput>;

export type PatientResolveCriteria = {
  organizationId: string;
  /** Palabras en minúsculas y sin tildes; cada una debe aparecer en `firstName` o `lastName`. */
  nameTokens: string[];
  /** Documento con solo letras y dígitos, en mayúsculas; null si no se filtra por documento. */
  documentNumber: string | null;
  limit: number;
};

export abstract class PatientRepository {
  /**
   * Crea el paciente respetando el cupo del plan (`null`: sin cupo). Lanza
   * `PlanLimitReachedException` si la organización ya lo alcanzó.
   */
  abstract create(
    patient: PatientCreateData,
    patientLimit: number | null,
  ): Promise<Patient>;
  /** Pacientes que ocupan cupo del plan (no eliminados). */
  abstract countSeats(organizationId: string): Promise<number>;
  abstract findById(id: string, organizationId: string,): Promise<Patient | null>;
  abstract findByFilters(
    filters: FindPatientsFilters,
  ): Promise<PaginatedResult<Patient>>;
  /**
   * Pacientes activos y no eliminados de la organización que cumplen todos los
   * criterios (ver `PatientResolveCriteria`), ordenados por apellido y nombre,
   * hasta `limit` filas.
   */
  abstract resolveCandidates(criteria: PatientResolveCriteria): Promise<Patient[]>;
  abstract update(patient: Patient): Promise<Patient>;
  abstract softDelete(
    id: string,
    organizationId: string,
    deletedByMembershipId: string,
  ): Promise<Patient>;
}
