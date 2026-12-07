/** Estados de Branch (diccionario 3.5). */
export const BRANCH_STATUSES = {
  active: 'ACTIVE',
  inactive: 'INACTIVE',
} as const;

/** Cambios de estado de una sucursal desde Core (HAG-142). */
export type BranchStatusAction = 'deactivate' | 'reactivate';

export const BRANCH_AUDIT_ACTIONS: Record<BranchStatusAction, string> = {
  deactivate: 'BRANCH_DEACTIVATED',
  reactivate: 'BRANCH_REACTIVATED',
};

export type ChangeBranchStatusInput = {
  action: BranchStatusAction;
  branchId: string;
  /** Motivo opcional; se guarda en la auditoría. */
  reason: string | null;
  actor: { userId: string; membershipId: string };
  client: { ipAddress: string | null; userAgent: string | null };
};

export type ChangeBranchStatusResult = {
  branchId: string;
  organizationId: string;
  status: string;
  /** false si la sucursal ya estaba en el estado pedido: no se escribe nada. */
  changed: boolean;
};
