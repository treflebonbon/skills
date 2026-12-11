import assert from "node:assert/strict";
import { test } from "node:test";

import {
  artifacts,
  validateDocument,
  verificationGraph,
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

test("検証の関係図はストーリー・ルール・既存テスト・検証候補を段で並べ、未分類を分ける", () => {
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
