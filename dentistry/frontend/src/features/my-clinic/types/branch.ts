/** Respuesta de GET /branches (Dentistry, HAG-103). */
export type MyBranchDto = {
  id: string;
  name: string;
  /** Zona IANA de la sucursal. */
  timeZone: string;
  isActive: boolean;
};

export type MyBranchesDto = {
  /** null si la sucursal del token ya no está asignada. */
  activeBranchId: string | null;
  branches: MyBranchDto[];
};

/** Resultado de la Server Action de cambio de sucursal. */
export type SwitchBranchResult = { ok: true } | { ok: false; message: string };
