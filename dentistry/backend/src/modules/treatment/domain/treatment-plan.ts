import type { ProcedureTargetType } from '../../clinical-encounter/domain/entities/clinical-encounter.entity.js';

export type PlanStep = {
  id: string;
  quotationItemId: string;
  targetType: ProcedureTargetType;
  toothNumber: string | null;
  targetDescription: string | null;
  description: string;
};

export type PlanChange = {
  actorMembershipId: string;
} & ({ kind: 'add'; step: PlanStep } | { kind: 'cancel'; id: string });

export type PlannedProcedure = Omit<PlanStep, 'targetType'> & {
  targetType: string;
  status: string;
};
