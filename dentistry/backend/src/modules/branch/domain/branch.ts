/** Permiso de Core que habilita ver y cambiar entre las sucursales asignadas (HAG-103). */
export const BRANCH_SWITCH_PERMISSION = 'dentistry:branches:switch';

/** Sucursal asignada a la membresía, lista para mostrarse en "Mi clínica". */
export type AssignedBranch = {
  id: string;
  name: string;
  /** Zona IANA de la sucursal (o la de la organización como respaldo). */
  timeZone: string;
};

export type MyBranches = {
  /** Sucursal activa del token; null si la membresía no tiene ninguna. */
  activeBranchId: string | null;
  branches: (AssignedBranch & { isActive: boolean })[];
};
