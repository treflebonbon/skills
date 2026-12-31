// @ts-check
// studio の文書から共通コアへの射影。studio の JSON は変えず、読み取るだけで、ID を保つ。
// 根拠区分と提案区分の読み替えは、../../core/core.mjs が定める。仕様は ../../references/core.md の「studio の文書との対応」。
import { evidenceKindOfOrigin, proposalOfStudioItem } from "../../core/core.mjs";
import { canonical } from "./model.mjs";

/** @import { Core, Proposal } from "../../core/core.mjs" */
/** @typedef {{id: string, data: {origin: string}, label?: string, source?: string, target?: string}} GraphItem */
/** @typedef {Record<Proposal, {nodes: GraphItem[], edges: GraphItem[]}>} Models */

/** @type {Proposal[]} */
const VIEWS = ["current", "proposed"];

// 節点と辺の、位置を除いた内容。models.proposed の項目が現行の同じ ID と同一かの判定に使う。
/**
 * @param {string} kind
 * @param {GraphItem} item
 */
const contentOf = (kind, item) =>
  canonical(
    kind === "node"
      ? { data: item.data }
      : { data: item.data, label: item.label, source: item.source, target: item.target },
  );

/** @param {{models: Models}} doc */
const graphLayer = (doc) =>
  VIEWS.flatMap((view) =>
    ["node", "edge"].flatMap((kind) => {
      const key = kind === "node" ? "nodes" : "edges";
      const items = doc.models[view][key];
      const current = doc.models.current[key];
      return items.map((item) => {
        const same = current.find((c) => c.id === item.id);
        const origin = item.data.origin;
        return {
          evidenceKind: evidenceKindOfOrigin(origin),
          id: item.id,
          kind,
          proposal: proposalOfStudioItem({
            identicalToCurrent: !!same && contentOf(kind, same) === contentOf(kind, item),
            origin,
            placement: view,
          }),
          view,
        };
      });
    }),
  );

// 戻り値: コア（業務ルール・代表例・用語）、skipped（コアに入れられなかった項目）、グラフ層（節点と辺の区分。ID で studio の文書を指す）、retired（studio の層のまま）。
// studio に「機能」の概念はなく、業務フローの節点はグラフ層に残る。検証記録（既存テスト・候補・ユーザーストーリー）も studio の層に残る。
/**
 * @param {object} doc
 * @param {Models} doc.models
 * @param {{id: string, statement: string, origin: string, model: Proposal}[]} [doc.rules]
 * @param {{id: string, title: string, status: string, model: Proposal}[]} doc.scenarios
 * @param {{term: string, definition: string, status: string, evidence: unknown[]}[]} doc.glossary
 * @param {unknown[]} [doc.retired]
 */
export function studioToCore(doc) {
  const rules = (doc.rules ?? []).map((r) => ({
    ...r,
    evidenceKind: evidenceKindOfOrigin(r.origin),
    proposal: proposalOfStudioItem({ origin: r.origin, placement: r.model }),
  }));
  // シナリオに origin はない。根拠付き（confirmed）はコードの根拠を持つので code-verified、草案は未確認。
  /** @satisfies {Core["examples"]} */
  const examples = doc.scenarios.map((s) => ({
    ...s,
    evidenceKind: s.status === "confirmed" ? "code-verified" : "unverified",
    proposal: proposalOfStudioItem({ placement: s.model }),
  }));
  // 用語に origin はない。confirmed は合意済み、または既存の正本の用語集に由来するので approved-decision、草案は未確認。
  // 意味が空の用語は、studio では有効（草案として書き始めた段階）だが、コアの用語には意味が要る。
  // コアには入れず、skipped に残して、黙って消えないようにする。
  const defined = doc.glossary.filter((g) => g.definition.trim() !== "");
  const skipped = doc.glossary
    .filter((g) => g.definition.trim() === "")
    .map((g) => ({ kind: "term", term: g.term, reason: "意味が空です" }));
  /** @satisfies {Core["terms"]} */
  const terms = defined.map((g) => ({
    evidence: g.evidence,
    evidenceKind: g.status === "confirmed" ? "approved-decision" : "unverified",
    meaning: g.definition,
    proposal: "current",
    status: g.status,
    term: g.term,
  }));
  /** @satisfies {Core} */
  const core = { examples, features: [], rules, terms };
  return {
    core,
    graph: graphLayer(doc),
    retired: doc.retired ?? [],
    skipped,
  };
}
