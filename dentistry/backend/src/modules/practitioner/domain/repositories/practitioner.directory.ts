import type { Practitioner, PractitionerScope } from '../practitioner.js';

/** Directorio de profesionales leído de Core por id, sin FK cruzadas. */
export abstract class PractitionerDirectory {
  abstract list(scope: PractitionerScope): Promise<Practitioner[]>;
}
