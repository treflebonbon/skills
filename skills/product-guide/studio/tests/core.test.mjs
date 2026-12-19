// 共通コア（../../core/core.mjs）が Node 20+ から読めること、origin の読み替えが studio の語彙と一致すること。
import assert from "node:assert/strict";
import test from "node:test";
import { evidenceKindOfOrigin, proposalOfStudioItem } from "../../core/core.mjs";
import { ORIGINS } from "../src/model.mjs";

test("studio の origin は、すべて根拠区分に読み替えられる", () => {
  const kinds = Object.keys(ORIGINS).map(evidenceKindOfOrigin);
  assert.deepEqual(kinds.sort(), ["approved-decision", "code-verified", "inferred", "unverified"]);
});

test("origin proposal は提案、agreement は格納先で提案区分が決まる", () => {
  assert.equal(proposalOfStudioItem({ origin: "proposal", placement: "current" }), "proposed");
  assert.equal(proposalOfStudioItem({ origin: "agreement", placement: "current" }), "current");
  assert.equal(proposalOfStudioItem({ origin: "agreement", placement: "proposed" }), "proposed");
});
