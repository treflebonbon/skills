import assert from "node:assert/strict";
import { test } from "node:test";

import {
  artifacts,
  reconcile,
  signature,
  validateDocument,
  verificationOf,
} from "../src/model.mjs";
import { example } from "./fixture.mjs";

const REVISION = "b".repeat(40);
const ref = {
  line: 12,
  path: "tests/accept.test.ts",
  revision: REVISION,
  symbol: "再受諾を拒否する",
};
const rule = (extra = {}) => ({
  evidence: [],
  id: "accept-once",
  kind: "INVARIANT",
  model: "current",
  origin: "inference",
  statement: "受諾済みの依頼は再受諾できない",
  targets: ["accept"],
  ...extra,
});
const existingTest = (extra = {}) => ({
  boundary: { evidence: [ref], kind: "DOMAIN", origin: "code" },
  evidence: [ref],
  id: "accept-once-test",
  result: { status: "READ" },
  rules: ["accept-once"],
  title: "再受諾を拒否するテスト",
  ...extra,
});
const story = (extra = {}) => ({
  actor: "受注担当者",
  benefit: "二重に請求しない",
  evidence: [],
  id: "no-double-accept",
  model: "current",
  origin: "inference",
  rules: ["accept-once"],
  title: "二重受諾を防ぐ",
  want: "受諾済みの依頼を再受諾させない",
  ...extra,
});
const v5 = (mutate = () => {}) => {
  const doc = {
    ...example(),
    existingTests: [existingTest()],
    rules: [rule()],
    schemaVersion: 5,
    userStories: [story()],
    verificationCandidates: [],
  };
  mutate(doc);
  return doc;
};

test("v5の文書はuserStoriesを持て、省略・不正な参照は拒否される", () => {
  assert.doesNotThrow(() => validateDocument(v5()));
  assert.doesNotThrow(() => validateDocument(v5((d) => (d.userStories = []))));
  for (const [mutate, message] of [
    [(d) => delete d.userStories, /userStoriesは配列/u],
    [(d) => (d.userStories[0].rules = ["missing"]), /ユーザーストーリーの業務ルールが見つかりません/u],
    [(d) => (d.userStories[0].rules = []), /ユーザーストーリーの業務ルールが見つかりません/u],
    [
      (d) => {
        d.rules.push(rule({ id: "accept-proposed", model: "proposed" }));
        d.userStories[0].rules = ["accept-proposed"];
      },
      /ユーザーストーリーは同じ.*業務ルールだけを指せます/u,
    ],
    [(d) => (d.userStories[0].actor = ""), /ユーザーストーリーの形式が不正/u],
    [(d) => (d.userStories[0].model = "x"), /ユーザーストーリーの形式が不正/u],
    [(d) => d.userStories.push(story()), /IDが不正または重複/u],
    [(d) => (d.userStories[0].origin = "code"), /根拠が必要/u],
  ]) {
    assert.throws(() => validateDocument(v5(mutate)), message);
  }
});

test("v2〜v4はv5の項目がなければ開け、あればschemaVersion: 5が必要と拒否し、v5でもv4の項目は通る", () => {
  for (const version of [3, 4]) {
    const old = v5((d) => {
      d.schemaVersion = version;
      delete d.userStories;
    });
    assert.doesNotThrow(() => validateDocument(old));
    for (const mutate of [
      (d) => (d.userStories = []),
      (d) => (d.existingTests[0].rules = []),
    ]) {
      const bad = structuredClone(old);
      mutate(bad);
      assert.throws(() => validateDocument(bad), /schemaVersion: 5/u);
    }
  }
  const v2 = example();
  v2.userStories = [];
  assert.throws(() => validateDocument(v2), /schemaVersion: 5/u);
  const v4Field = v5((d) => {
    d.scenarios = [
      {
        evidence: [],
        given: ["依頼が受諾済み"],
        id: "s1",
        model: "current",
        rules: ["accept-once"],
        status: "draft",
        then: ["拒否される"],
        title: "再受諾",
        when: "受諾する",
      },
    ];
    d.existingTests[0].method = "PROPERTY";
  });
  assert.doesNotThrow(() => validateDocument(v4Field));
});

test("孤立した既存テストはv5でだけ許され、そのDELETE候補はruleを省略できる", () => {
  const isolated = existingTest({ id: "orphan", rules: [], title: "孤立したテスト" });
  const del = {
    boundary: { evidence: [ref], kind: "DOMAIN", origin: "code" },
    decision: "DELETE",
    error: "なし",
    evidence: [ref],
    id: "del-orphan",
    reason: "どの業務ルールも守っていないため",
    tests: ["orphan"],
    title: "孤立したテストを削除する",
  };
  assert.doesNotThrow(() =>
    validateDocument(
      v5((d) => {
        d.existingTests.push(isolated);
        d.verificationCandidates.push(del);
      })
    )
  );
  assert.throws(
    () =>
      validateDocument(
        v5((d) => {
          d.existingTests.push(isolated);
          d.verificationCandidates.push({ ...del, reason: "" });
        })
      ),
    /保留以外の検証候補/u
  );
  assert.throws(
    () =>
      validateDocument(
        v5((d) => {
          d.verificationCandidates.push({ ...del, tests: ["accept-once-test"] });
        })
      ),
    /保留以外の検証候補/u
  );
});

test("ストーリーの削除はretired記録が必要で、黙った削除・版の引き下げ・ID再利用・ルールだけの削除は拒否される", () => {
  const before = validateDocument(v5());
  const saved = {
    document: before,
    lastExport: { id: "export-1", signature: signature(before) },
    seed: signature(before),
  };
  const update = (mutate) => {
    const next = {
      ...structuredClone(before),
      basedOn: { exportId: "export-1", revision: "r1" },
      revision: "r2",
    };
    mutate(next);
    return reconcile(next, saved).conflict;
  };
  const retire = (entity, item) => ({ entity, item, view: "verification" });
  assert.equal(update(() => {}), false);
  assert.equal(update((d) => d.userStories.pop()), true);
  assert.equal(
    update((d) => d.retired.push(retire("userStory", d.userStories.pop()))),
    false
  );
  assert.equal(
    update((d) => {
      d.schemaVersion = 4;
      delete d.userStories;
    }),
    true
  );
  assert.equal(
    update((d) => {
      d.retired.push(retire("userStory", d.userStories.pop()));
      d.rules.push(rule({ id: "no-double-accept", statement: "別の対象" }));
    }),
    true
  );
  assert.throws(
    () =>
      update((d) => {
        d.retired.push(retire("rule", d.rules.pop()));
        d.existingTests[0].rules = [];
      }),
    /ユーザーストーリーの業務ルールが見つかりません/u
  );
  const retired = validateDocument(
    v5((d) => {
      d.retired.push(retire("userStory", d.userStories.pop()));
      d.comments.push({
        id: "c1",
        target: { id: "no-double-accept", view: "verification" },
        text: "確認してください",
      });
    })
  );
  assert.equal(
    retired.retired.filter((r) => r.item.id === retired.comments[0].target.id)
      .length,
    1
  );
});

test("ストーリーはverification.mdに出て、verificationOfは省略時に空を返す", () => {
  const md = artifacts(validateDocument(v5()))["verification.md"];
  assert.match(md, /ユーザーストーリー: 二重受諾を防ぐ/u);
  assert.match(md, /受注担当者/u);
  assert.deepEqual(verificationOf(example()).userStories, []);
});

const notes = (mutate) =>
  artifacts(validateDocument(v5(mutate)))["verification.md"];
const adapter = { evidence: [ref], kind: "ADAPTER_INTEGRATION", origin: "code" };

test("verification.mdは孤立した既存テストを注記し、孤立はMERGEを拒否する根拠にならない", () => {
  assert.doesNotMatch(notes(), /孤立/u);
  const orphan = existingTest({ id: "orphan", rules: [], title: "孤立したテスト" });
  assert.match(
    notes((d) => d.existingTests.push(orphan)),
    /孤立した既存テスト: 孤立したテスト（orphan）/u
  );
  assert.doesNotThrow(() =>
    validateDocument(
      v5((d) => {
        d.existingTests.push(orphan);
        d.verificationCandidates.push({
          boundary: orphan.boundary,
          decision: "MERGE",
          error: "重複",
          evidence: [ref],
          id: "merge",
          reason: "統合する",
          rule: "accept-once",
          tests: ["accept-once-test"],
          title: "統合",
        });
      })
    )
  );
});

test("孤立した既存テストも、境界・手法・根拠を含む完全な記録で出す", () => {
  const md = notes((d) =>
    d.existingTests.push(
      existingTest({ id: "orphan", method: "MBT", rules: [], title: "孤立したテスト" })
    )
  );
  const record = md.slice(md.indexOf("### 既存テスト: 孤立したテスト"));
  assert.match(record, /ID: orphan/u);
  assert.match(record, /検証の境界: /u);
  assert.match(record, /手法/u);
});

test("重複の疑いは同ルール・同境界・同手法の既存テストにだけ付く", () => {
  const withSecond = (second, first = {}) =>
    notes((d) => {
      Object.assign(d.existingTests[0], { method: "MBT", ...first });
      d.existingTests.push(existingTest({ id: "t2", method: "MBT", title: "二つ目", ...second }));
    });
  assert.match(withSecond({}), /重複の疑い: 再受諾を拒否するテスト（.*）、二つ目（t2）/u);
  assert.doesNotMatch(withSecond({ boundary: adapter }), /- 重複の疑い: /u);
  assert.doesNotMatch(withSecond({ method: "MUTATION" }), /- 重複の疑い: /u);
  assert.doesNotMatch(withSecond({ rules: [] }), /- 重複の疑い: /u);
  const three = notes((d) => {
    d.existingTests[0].method = "MBT";
    d.existingTests.push(
      existingTest({ boundary: adapter, id: "t2", method: "MBT" }),
      existingTest({ id: "t3", method: "MUTATION" })
    );
  });
  assert.doesNotMatch(three, /- 重複の疑い: /u);
});
