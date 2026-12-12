import type { AuthenticatedPrincipal } from '../../../auth/application/contracts/authenticated-principal.js';

/** Estados de OrganizationMembership (diccionario 3.6). */
export const MEMBERSHIP_STATUSES = {
  invited: 'INVITED',
  active: 'ACTIVE',
  suspended: 'SUSPENDED',
  left: 'LEFT',
} as const;

/** Cambios de estado de una membresía desde Core (HAG-130). */
export type MembershipStatusAction = 'suspend' | 'reactivate' | 'remove';

export const MEMBERSHIP_AUDIT_ACTIONS: Record<MembershipStatusAction, string> = {
  suspend: 'MEMBERSHIP_SUSPENDED',
  reactivate: 'MEMBERSHIP_REACTIVATED',
  remove: 'MEMBERSHIP_REMOVED',
};

export type MembershipStatusActor = {
  userId: string;
  membershipId: string;
  organizationId: string;
};

export type ChangeMembershipStatusInput = {
  team?: AuthenticatedPrincipal;
  action: MembershipStatusAction;
  organizationId: string;
  targetUserId: string;
  /** Motivo opcional; se guarda en la auditoría. */
  reason: string | null;
  actor: MembershipStatusActor;
  client: { ipAddress: string | null; userAgent: string | null };
  now: Date;
};

export type ChangeMembershipStatusResult = {
  membershipId: string;
  organizationId: string;
  userId: string;
  status: string;
  /** Fecha de la baja; null si la membresía sigue vigente. */
  deletedAt: Date | null;
  /** false si la membresía ya estaba en el estado pedido: no se escribe nada. */
  changed: boolean;
  revokedSessions: number;
};
