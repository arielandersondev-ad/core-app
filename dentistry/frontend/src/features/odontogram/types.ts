import type { findings, interventions } from "./classification";

export type Mark = {
  finding: "" | keyof typeof findings;
  intervention: "" | keyof typeof interventions;
};

export type Revision = {
  id: string;
  revisionNumber: number;
  clinicalDate: string;
  recordedAt: string;
  authorMembershipId: string;
  templateVersion: string;
  correctionOfRevisionId?: string | null;
};

export type RevisionDetail = Revision & { encounterVoided?: boolean; procedureIds?: string[] | null; state: Record<string, Mark>; correctionReason?: string | null; clinicalEncounterId?: string | null; authorName?: string | null };

export type Selection = { tooth: string; surface: string };
