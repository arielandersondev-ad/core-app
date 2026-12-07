/** Nombres visibles de la sesión; se leen de Core por id. */
export type SessionProfile = {
  user: { firstName: string; lastName: string } | null;
  organizationName: string | null;
  /** Nombre de la sucursal activa del token; null si no hay o no es de la organización. */
  activeBranchName: string | null;
};

export abstract class SessionProfileReader {
  abstract read(
    userId: string,
    organizationId: string,
    activeBranchId?: string | null,
  ): Promise<SessionProfile>;
}
