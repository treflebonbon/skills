import assert from "node:assert/strict";
import { test } from "node:test";

import {
  artifacts,
  decisionCard,
  validateDocument,
  verificationGraph,
  rulesWithoutTests,
} from "../src/model.mjs";
import { example } from "./fixture.mjs";

const ref = {
  line: 1,
  path: "tests/a.test.ts",
  revision: "b".repeat(40),
  symbol: "s",
};
const boundary = { evidence: [ref], kind: "DOMAIN", origin: "code" };
const rule = (id) => ({
  evidence: [],
  id,
  kind: "INVARIANT",
  model: "current",
  origin: "inference",
  statement: `規則 ${id}`,
  targets: ["accept"],
});
const existingTest = (id, extra = {}) => ({
  boundary,
  evidence: [ref],
  id,
  result: { status: "READ" },
  rules: ["r1"],
  title: `テスト ${id}`,
  ...extra,
});
const candidate = (id, extra = {}) => ({
  boundary,
  decision: "ADD",
  error: "誤り",
  evidence: [ref],
  id,
  reason: "理由",
  rule: "r1",
  tests: [],
  title: `候補 ${id}`,
  ...extra,
});
const hold = candidate("c-hold", { decision: "HOLD" });
delete hold.rule;
const doc = () =>
  validateDocument({
    ...example(),
    existingTests: [
      existingTest("t1", { method: "MBT" }),
      existingTest("t2", { method: "MBT" }),
      existingTest("orphan", { rules: [] }),
    ],
    rules: [rule("r1"), rule("r2")],
    schemaVersion: 5,
    userStories: [
      {
        actor: "担当者",
        benefit: "効果",
        evidence: [],
        id: "s1",
        model: "current",
        origin: "inference",
        rules: ["r1"],
        title: "物語",
        want: "望み",
      },
    ],
    verificationCandidates: [
      candidate("c-add", { tests: ["t1"] }),
      hold,
      candidate("c-no", { decision: "DECLINE", method: "MBT" }),
    ],
  });

test("検証の関係図はユーザーストーリー・ルール・既存テスト・検証候補を段で並べ、未分類を分ける", () => {
  const g = verificationGraph(doc());
  const lane = (id) => g.nodes.find((n) => n.itemId === id).lane;
  assert.equal(lane("s1"), "story");
  assert.equal(lane("r1"), "rule");
  assert.equal(lane("t1"), "work");
  assert.equal(lane("c-add"), "work");
  assert.equal(lane("r2"), "unclassified");
  assert.equal(lane("c-hold"), "unclassified");
  assert.equal(lane("c-no"), "unclassified");
  const has = (a, b) =>
    g.edges.some(
      (e) => e.source.endsWith(`:${a}`) && e.target.endsWith(`:${b}`)
    );
  assert.ok(has("s1", "r1"));
  assert.ok(has("r1", "t1"));
  assert.ok(has("r1", "c-add"));
  assert.ok(has("c-add", "t1"));
  assert.ok(has("r1", "c-no"));
  assert.ok(g.nodes.every((n) => Number.isFinite(n.x) && Number.isFinite(n.y)));
});

test("孤立と重複の疑いは文言で示す", () => {
  const g = verificationGraph(doc());
  const note = (id) => g.nodes.find((n) => n.itemId === id).note;
  assert.equal(note("orphan"), "孤立の疑い");
  assert.equal(note("t1"), "重複の疑い");
  assert.equal(note("t2"), "重複の疑い");
  assert.equal(note("r1"), undefined);
});

test("verification.mdのMermaidはHTMLと同じ要素・関係を持つ", () => {
  const d = doc();
  const g = verificationGraph(d);
  const md = artifacts(d)["verification.md"];
  const block = md.match(/## 検証の関係図\n```mermaid\n([\s\S]*?)\n```/u)?.[1];
  assert.ok(block, "mermaid block");
  assert.match(block, /subgraph .*未分類/u);
  for (const n of g.nodes) {
    assert.ok(block.includes(n.title), n.title);
  }
  assert.match(block, /孤立の疑い/u);
  assert.match(block, /重複の疑い/u);
  assert.equal([...block.matchAll(/-->/gu)].length, g.edges.length);
});

test("要素のない文書では図を出さない", () => {
  const md = artifacts(validateDocument(example()))["verification.md"];
  assert.doesNotMatch(md, /検証の関係図/u);
});

const story = (id, rules) => ({
  actor: "担当者",
  benefit: "効果",
  evidence: [],
  id,
  model: "current",
  origin: "inference",
  rules,
  title: `物語 ${id}`,
  want: "望み",
});
const cardDoc = () =>
  validateDocument({
    ...example(),
    existingTests: [
      existingTest("t1", { method: "MBT", rules: ["r1", "r2"] }),
      existingTest("t2", { method: "MBT", rules: ["r1"] }),
    ],
    rules: [rule("r1"), rule("r2")],
    schemaVersion: 5,
    userStories: [story("s1", ["r1"]), story("s2", ["r2"])],
    verificationCandidates: [
      candidate("c-del", { decision: "DELETE", tests: ["t1"] }),
      candidate("c-add"),
      hold,
    ],
  });

test("判断カード: DELETEは他のテストが守らないルールとストーリーだけを示す", () => {
  const card = decisionCard(cardDoc(), "c-del");
  assert.deepEqual(
    card.lost.rules.map((r) => r.id),
    ["r2"]
  );
  assert.deepEqual(
    card.lost.stories.map((s) => s.id),
    ["s2"]
  );
  assert.equal(card.error, "誤り");
});

test("判断カード: ルールを守らない孤立テストの削除は孤立と示し、HTMLとverification.mdで同じ", () => {
  const orphanDel = candidate("c-del", { decision: "DELETE", tests: ["t1"] });
  delete orphanDel.rule;
  const isolated = validateDocument({
    ...example(),
    existingTests: [
      existingTest("t1", { method: "MBT", rules: [] }),
      existingTest("t2", { method: "MBT", rules: ["r1"] }),
    ],
    rules: [rule("r1")],
    schemaVersion: 5,
    userStories: [],
    verificationCandidates: [orphanDel],
  });
  assert.equal(
    decisionCard(isolated, "c-del").lostText,
    "なし（どのルールも守っていない既存テストです）"
  );
  assert.match(
    artifacts(isolated)["verification.md"],
    /- 守られなくなる範囲: なし（どのルールも守っていない既存テストです）/u
  );
  const kept = validateDocument({
    ...isolated,
    verificationCandidates: [
      candidate("c-del", { decision: "DELETE", tests: ["t2"] }),
    ],
    existingTests: [
      existingTest("t1", { method: "MBT", rules: ["r1"] }),
      existingTest("t2", { method: "MBT", rules: ["r1"] }),
    ],
  });
  assert.equal(
    decisionCard(kept, "c-del").lostText,
    "なし（他の既存テストが同じルールを守っています）"
  );
});

test("判断カード: 空の項目と他の判断は決めた文言を出す", () => {
  const d = cardDoc();
  const add = decisionCard(d, "c-add");
  assert.equal(add.lostText, "変化なし");
  assert.equal(add.limits, "保証範囲は未記入");
  assert.equal(decisionCard(d, "nope"), undefined);
});

test("判断カードの内容がverification.mdに出る", () => {
  const md = artifacts(cardDoc())["verification.md"];
  assert.match(md, /- 守られなくなる範囲: 業務ルール: 規則 r2 \/ ユーザーストーリー: 物語 s2/u);
  assert.match(md, /- 守られなくなる範囲: 変化なし/u);
  assert.match(md, /- 保証しないこと: 保証範囲は未記入/u);
});

test("現行ルールのテスト紐付けは実行結果・代表例・候補・ストーリーと独立する", () => {
  const d = doc();
  const ids = () => rulesWithoutTests(d).map((r) => r.id);
  assert.deepEqual(ids(), ["r2"]);
  d.rules.push({ ...rule("r3"), model: "proposed" }, { ...rule("r4"), origin: "proposal" });
  d.userStories[0].rules.push("r2");
  d.verificationCandidates.push(candidate("c-new", { rule: "r2" }));
  d.scenarios.push({ rules: ["r2"] });
  assert.deepEqual(ids(), ["r2"]);
  d.existingTests[0].rules.push("r2");
  assert.deepEqual(ids(), []);
  assert.deepEqual(rulesWithoutTests(example()), []);
});
