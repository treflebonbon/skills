// 共通コア。wiki / document / studio が共有する、機能・業務ルール・代表例・用語の定義。
// 依存を持たない素の ESM で、Bun（wiki の CLI）と Node 20+（studio）の両方から読める。
// 仕様は references/core.md、決定の理由は ADR 0012。

export const EVIDENCE_KINDS = ["code-verified", "approved-decision", "inferred", "unverified"];
export const PROPOSALS = ["current", "proposed"];
export const AVAILABILITIES = ["available", "in-development", "proposed", "unknown"];

// studio の origin から根拠区分への読み替え。
const ORIGIN_TO_EVIDENCE = {
  code: "code-verified",
  agreement: "approved-decision",
  inference: "inferred",
  proposal: "unverified",
};

export function evidenceKindOfOrigin(origin) {
  if (!Object.hasOwn(ORIGIN_TO_EVIDENCE, origin))
    throw new Error(`未知の origin です: ${String(origin)}`);
  return ORIGIN_TO_EVIDENCE[origin];
}

// studio の項目の提案区分。origin が proposal なら常に提案。models.current の項目は現行。
// models.proposed の項目は、現行の同じ ID の項目と同一なら現行（変更のないコピー）、違えば提案。
export function proposalOfStudioItem({ origin, placement, identicalToCurrent = false }) {
  if (origin === "proposal") return "proposed";
  if (placement === "current") return "current";
  return identicalToCurrent ? "current" : "proposed";
}

// 複数の根拠を持つ項目は、最も強い根拠区分で代表させる（EVIDENCE_KINDS の先頭ほど強い）。
export function strongestEvidence(kinds) {
  const rank = kinds.map((k) => EVIDENCE_KINDS.indexOf(k));
  if (!rank.length || rank.includes(-1)) throw new Error("根拠区分の一覧が空か、未知の値を含みます");
  return EVIDENCE_KINDS[Math.min(...rank)];
}

// 本文に載せてよい（確認した）根拠区分。
export const isConfirmed = (kind) => kind === "code-verified" || kind === "approved-decision";

// 項目の種類ごとの必須項目。全項目が根拠区分と提案区分を持つ。
const SHAPES = {
  features: ["name"],
  rules: ["id", "statement"],
  examples: ["id", "title"],
  terms: ["term", "meaning"],
};

// コアの整合を検査して、違反の文言を返す。空なら整合している。
export function validateCore(core) {
  const errors = [];
  for (const [kind, required] of Object.entries(SHAPES)) {
    (core[kind] ?? []).forEach((item, i) => {
      const at = `core.${kind}[${i}]`;
      for (const key of required)
        if (typeof item[key] !== "string" || !item[key].trim())
          errors.push(`${at}.${key}: 空でない文字列が必要です`);
      if (!EVIDENCE_KINDS.includes(item.evidenceKind))
        errors.push(`${at}.evidenceKind: ${EVIDENCE_KINDS.join(" / ")} のいずれかが必要です`);
      if (!PROPOSALS.includes(item.proposal))
        errors.push(`${at}.proposal: ${PROPOSALS.join(" / ")} のいずれかが必要です`);
      if (kind === "features" && item.availability === "proposed" && item.proposal !== "proposed")
        errors.push(`${at}.proposal: 提供状況が proposed の機能の提案区分は、提案（proposed）です`);
    });
  }
  return errors;
}
