/**
 * Permiso que distingue a un profesional: quien puede registrar atenciones
 * clínicas es quien atiende pacientes y, por tanto, puede tener citas a su nombre.
 */
export const PRACTITIONER_PERMISSION = 'dentistry:encounters:create';

/** Membresía de Core que atiende en Dentistry; solo los datos que muestra la agenda. */
export type Practitioner = {
  membershipId: string;
  displayName: string;
  roleName: string | null;
  /** Sucursales del profesional dentro del alcance consultado. */
  branchIds: string[];
};

export type PractitionerScope = {
  organizationId: string;
  /** Solo se devuelven profesionales asignados a alguna de estas sucursales. */
  branchIds: string[];
};
