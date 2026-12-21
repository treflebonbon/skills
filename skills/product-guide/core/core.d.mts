export type EvidenceKind = "code-verified" | "approved-decision" | "inferred" | "unverified";
export type Proposal = "current" | "proposed";
export type CoreItem = { evidenceKind: EvidenceKind; proposal: Proposal };
export type Core = {
  features: (CoreItem & { name: string; availability?: string })[];
  rules: (CoreItem & { id: string; statement: string })[];
  examples: (CoreItem & { id: string; title: string })[];
  terms: (CoreItem & { term: string; meaning: string })[];
};
export const EVIDENCE_KINDS: readonly EvidenceKind[];
export const PROPOSALS: readonly Proposal[];
export function evidenceKindOfOrigin(origin: string): EvidenceKind;
export function proposalOfStudioItem(item: {
  // Studio のシナリオには origin がない。
  origin?: string;
  placement: Proposal;
  identicalToCurrent?: boolean;
}): Proposal;
export function strongestEvidence(kinds: readonly EvidenceKind[]): EvidenceKind;
export function isConfirmed(kind: EvidenceKind): boolean;
export function validateCore(core: Record<string, unknown>): string[];
