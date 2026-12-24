export type Mark = {
  finding: "" | "CARIES" | "FOLLOW_UP";
  intervention: "" | "SEALANT" | "RESTORATION";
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

export type RevisionDetail = Revision & { state: Record<string, Mark>; correctionReason?: string | null; clinicalEncounterId?: string | null; authorName?: string | null };

export type Selection = { tooth: string; surface: string };
