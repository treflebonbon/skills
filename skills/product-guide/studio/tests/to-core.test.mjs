// studio の文書から共通コアへの射影。studio の JSON は変えず、ID を保ったまま根拠区分と提案区分を付ける。
import assert from "node:assert/strict";
import test from "node:test";
import { validateCore } from "../../core/core.mjs";
import { studioToCore } from "../src/to-core.mjs";
import { example } from "./fixture.mjs";

const rule = (id, model, origin) => ({
  evidence: [],
  id,
  kind: "RULE",
  model,
  origin,
  statement: `${id} の業務ルール`,
  targets: ["accept"],
});
const scenario = (id, model, status) => ({
  evidence: [],
  given: ["前提"],
  id,
  model,
  status,
  then: ["結果"],
  title: `${id} の代表例`,
  when: "操作する",
});

const document = () => {
  const doc = example();
  doc.rules = [
    rule("r-code", "current", "code"),
    rule("r-agree-proposed", "proposed", "agreement"),
    rule("r-proposal", "current", "proposal"),
    rule("r-inference", "current", "inference"),
  ];
  doc.scenarios = [
    scenario("s-confirmed", "current", "confirmed"),
    scenario("s-draft", "proposed", "draft"),
  ];
  doc.glossary = [
    { definition: "業務上の意味", evidence: [], status: "confirmed", term: "依頼" },
    { definition: "仮の意味", evidence: [], status: "draft", term: "受諾" },
  ];
  return doc;
};
const by = (items, key, value) => items.find((x) => x[key] === value);

test("業務ルールは origin から根拠区分、model から提案区分を決め、ID を保つ", () => {
  const { core } = studioToCore(document());
  const at = (id) => by(core.rules, "id", id);
  assert.deepEqual([at("r-code").evidenceKind, at("r-code").proposal], ["code-verified", "current"]);
  // 合意済みの提案は approved-decision と提案区分の提案
  assert.deepEqual(
    [at("r-agree-proposed").evidenceKind, at("r-agree-proposed").proposal],
    ["approved-decision", "proposed"],
  );
  // origin が proposal の項目は、models.current にあっても提案
  assert.deepEqual([at("r-proposal").evidenceKind, at("r-proposal").proposal], ["unverified", "proposed"]);
  assert.deepEqual([at("r-inference").evidenceKind, at("r-inference").proposal], ["inferred", "current"]);
  assert.equal(at("r-code").statement, "r-code の業務ルール");
});

test("シナリオは代表例に、用語集は用語に射影する", () => {
  const { core } = studioToCore(document());
  assert.deepEqual(
    core.examples.map((x) => [x.id, x.evidenceKind, x.proposal]),
    [
      ["s-confirmed", "code-verified", "current"],
      ["s-draft", "unverified", "proposed"],
    ],
  );
  assert.deepEqual(
    core.terms.map((t) => [t.term, t.meaning, t.evidenceKind]),
    [
      ["依頼", "業務上の意味", "approved-decision"],
      ["受諾", "仮の意味", "unverified"],
    ],
  );
});

test("射影したコアは、コアの整合の検査を通る", () => {
  assert.deepEqual(validateCore(studioToCore(document()).core), []);
});

test("models.current は現行。models.proposed は、現行と同一のコピーなら現行、違えば提案", () => {
  const doc = document();
  doc.models.proposed.nodes[1].data.label = "受諾を確定する"; // accept だけ変える
  doc.models.proposed.edges[0].label = "期限内の依頼";
  const { graph } = studioToCore(doc);
  const at = (view, id) => graph.find((g) => g.view === view && g.id === id);
  assert.equal(at("current", "request").proposal, "current");
  assert.equal(at("proposed", "request").proposal, "current"); // 変更のないコピー
  assert.equal(at("proposed", "accept").proposal, "proposed");
  assert.equal(at("proposed", "request-accept").proposal, "proposed");
  assert.equal(at("current", "accept").proposal, "current");
  assert.equal(at("proposed", "accept-module").proposal, "current");
});

test("グラフ層の項目も、origin から根拠区分を持つ。origin が proposal なら提案", () => {
  const doc = document();
  doc.models.current.nodes[0].data.origin = "code";
  doc.models.proposed.nodes[0].data.origin = "proposal";
  const { graph } = studioToCore(doc);
  const at = (view, id) => graph.find((g) => g.view === view && g.id === id);
  assert.deepEqual([at("current", "request").evidenceKind, at("current", "request").proposal], ["code-verified", "current"]);
  assert.deepEqual([at("proposed", "request").evidenceKind, at("proposed", "request").proposal], ["unverified", "proposed"]);
});

test("origin が proposal の節点と辺は、現行と同一のコピーでも両方が提案になる", () => {
  const doc = example();
  for (const model of Object.values(doc.models)) {
    model.nodes[0].data.origin = "proposal";
    model.edges[0].data.origin = "proposal";
  }
  const { graph } = studioToCore(doc);
  for (const id of ["request", "request-accept"]) {
    assert.deepEqual(
      graph.filter((item) => item.id === id).map((item) => [item.view, item.proposal]),
      [["current", "proposed"], ["proposed", "proposed"]]
    );
  }
});

test("retired は studio の層に残り、コアに入らない。文書は変更されない", () => {
  const doc = document();
  doc.retired = [{ entity: "node", item: structuredClone(doc.models.proposed.nodes[0]), view: "proposed" }];
  doc.comments = [{ id: "c1", target: { id: "request", view: "proposed" }, text: "残す" }];
  const before = structuredClone(doc);
  const result = studioToCore(doc);
  assert.deepEqual(result.retired, before.retired);
  assert.ok(!JSON.stringify(result.core).includes("request")); // 退役した節点はコアにない
  assert.deepEqual(doc, before);
});

test("意味が空の用語は、コアに入れず skipped に残す。コアの検査は通る", () => {
  const doc = document();
  doc.glossary.push({ definition: "  ", evidence: [], status: "draft", term: "保留" });
  const { core, skipped } = studioToCore(doc);
  assert.deepEqual(core.terms.map((t) => t.term), ["依頼", "受諾"]);
  assert.deepEqual(skipped, [{ kind: "term", reason: "意味が空です", term: "保留" }]);
  assert.deepEqual(validateCore(core), []);
});
