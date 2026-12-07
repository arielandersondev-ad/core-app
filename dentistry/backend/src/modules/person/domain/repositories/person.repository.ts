import { Person } from '../entities/person.entity.js';

/** Filas por defecto y máximas de `GET /persons`. */
export const DEFAULT_PERSON_LIMIT = 50;
export const MAX_PERSON_LIMIT = 100;
/** Longitud máxima de la búsqueda que llega a SQL. */
export const MAX_PERSON_SEARCH_LENGTH = 100;

export interface ListPersonsFilter {
  organizationId: string;
  /** Cada palabra debe aparecer en el nombre, el apellido o el teléfono. */
  search?: string;
  onlyUnconverted?: boolean;
  /** Se acota a 1..`MAX_PERSON_LIMIT`; por defecto `DEFAULT_PERSON_LIMIT`. */
  limit?: number;
}

export function clampPersonLimit(limit: number | undefined): number {
  if (limit === undefined || !Number.isFinite(limit)) return DEFAULT_PERSON_LIMIT;
  return Math.min(Math.max(Math.trunc(limit), 1), MAX_PERSON_LIMIT);
}

export abstract class PersonRepository {
  abstract save(person: Person): Promise<Person>;
  abstract findById(id: string, organizationId: string): Promise<Person | null>;
  abstract list(filter: ListPersonsFilter): Promise<Person[]>;
  abstract markAsConverted(
    id: string,
    organizationId: string,
    patientId: string,
    updatedByMembershipId: string,
    convertedAt?: Date,
  ): Promise<void>;
}
