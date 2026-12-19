export type EvidenceKind = "code-verified" | "approved-decision" | "inferred" | "unverified";
export type Proposal = "current" | "proposed";
export const EVIDENCE_KINDS: readonly EvidenceKind[];
export const PROPOSALS: readonly Proposal[];
export const AVAILABILITIES: readonly string[];
export function evidenceKindOfOrigin(origin: string): EvidenceKind;
export function proposalOfStudioItem(item: {
  origin: string;
  placement: "current" | "proposed";
  identicalToCurrent?: boolean;
}): Proposal;
export function strongestEvidence(kinds: readonly EvidenceKind[]): EvidenceKind;
export function isConfirmed(kind: EvidenceKind): boolean;
export function validateCore(core: Record<string, unknown>): string[];
