import { expect, test } from "bun:test";
import { resolve } from "node:path";
import {
  type Core,
  type CoreItem,
  EVIDENCE_KINDS,
  PROPOSALS,
  evidenceKindOfOrigin,
  isConfirmed,
  proposalOfStudioItem,
  strongestEvidence,
  validateCore,
} from "../../skills/product-guide/core/core.mjs";

const core: Core = {
  features: [
    { name: "申請", availability: "available", evidenceKind: "code-verified", proposal: "current" },
  ],
  rules: [
    {
      id: "R1",
      statement: "締め日後は受け付けない。",
      evidenceKind: "approved-decision",
      proposal: "current",
    },
  ],
  examples: [
    { id: "X1", title: "締め日前の申請", evidenceKind: "code-verified", proposal: "current" },
  ],
  terms: [
    {
      term: "締め日",
      meaning: "受付の終了日",
      evidenceKind: "approved-decision",
      proposal: "current",
    },
  ],
};

test("origin は根拠区分へ読み替える", () => {
  expect(evidenceKindOfOrigin("code")).toBe("code-verified");
  expect(evidenceKindOfOrigin("agreement")).toBe("approved-decision");
  expect(evidenceKindOfOrigin("inference")).toBe("inferred");
  expect(evidenceKindOfOrigin("proposal")).toBe("unverified");
  expect(() => evidenceKindOfOrigin("guess")).toThrow("未知の origin です: guess");
  expect(EVIDENCE_KINDS).toHaveLength(4);
});

test("提案区分は、origin と格納先と、現行との同一性で決まる", () => {
  const p = proposalOfStudioItem;
  expect(p({ origin: "code", placement: "current" })).toBe("current");
  expect(p({ origin: "agreement", placement: "current" })).toBe("current");
  // origin が proposal の項目は、どこにあっても提案
  expect(p({ origin: "proposal", placement: "current" })).toBe("proposed");
  expect(p({ origin: "proposal", placement: "proposed", identicalToCurrent: true })).toBe(
    "proposed",
  );
  // models.proposed の項目は、現行と同一なら現行（変更のないコピー）、違えば提案
  expect(p({ origin: "code", placement: "proposed", identicalToCurrent: true })).toBe("current");
  expect(p({ origin: "code", placement: "proposed", identicalToCurrent: false })).toBe("proposed");
  expect(p({ origin: "agreement", placement: "proposed" })).toBe("proposed");
});

test("合意済みの提案は、approved-decision と提案区分の提案で表す", () => {
  expect(evidenceKindOfOrigin("agreement")).toBe("approved-decision");
  expect(proposalOfStudioItem({ origin: "agreement", placement: "proposed" })).toBe("proposed");
});

test("複数の根拠は、最も強い区分で代表させる。確認済みは 2 区分だけ", () => {
  expect(strongestEvidence(["unverified", "inferred", "approved-decision"])).toBe(
    "approved-decision",
  );
  expect(strongestEvidence(["inferred", "code-verified"])).toBe("code-verified");
  expect(strongestEvidence(["inferred"])).toBe("inferred");
  expect(() => strongestEvidence([])).toThrow("根拠区分の一覧が空か、未知の値を含みます");
  // 根拠が非常に多くても、引数の上限で落ちない
  expect(strongestEvidence(Array(300_000).fill("inferred"))).toBe("inferred");
  expect(isConfirmed("code-verified")).toBe(true);
  expect(isConfirmed("approved-decision")).toBe(true);
  expect(isConfirmed("inferred")).toBe(false);
  expect(isConfirmed("unverified")).toBe(false);
});

test("完全なコアは通る", () => {
  expect(validateCore(core)).toEqual([]);
});

test("全項目が根拠区分と提案区分を持つ。欠けると拒否する", () => {
  for (const kind of ["features", "rules", "examples", "terms"] as const) {
    const item: Required<CoreItem> = core[kind][0];
    for (const [key, values, invalid] of [
      ["evidenceKind", EVIDENCE_KINDS, "guess"],
      ["proposal", PROPOSALS, "retired"],
    ] as const) {
      const { [key]: _drop, ...rest } = item;
      const reason = `core.${kind}[0].${key}: ${values.join(" / ")} のいずれかが必要です`;
      expect(validateCore({ ...core, [kind]: [rest] })).toEqual([reason]);
      expect(validateCore({ ...core, [kind]: [{ ...item, [key]: invalid }] })).toEqual([reason]);
    }
  }
});

test("提供状況が提案の機能は、提案区分が現行だと拒否する", () => {
  const f = { name: "自動仕訳", availability: "proposed", evidenceKind: "inferred" };
  expect(validateCore({ ...core, features: [{ ...f, proposal: "current" }] }).join("\n")).toContain(
    "提案",
  );
  expect(validateCore({ ...core, features: [{ ...f, proposal: "proposed" }] })).toEqual([]);
});

test("コアは Bun と Node の両方で読める素の ESM である", () => {
  const url = resolve(import.meta.dir, "../../skills/product-guide/core/core.mjs");
  const p = Bun.spawnSync(
    [
      "node",
      "--input-type=module",
      "-e",
      `import(${JSON.stringify(url)}).then((m) => console.log(m.evidenceKindOfOrigin("code")))`,
    ],
    { stdout: "pipe", stderr: "pipe" },
  );
  expect(p.stdout.toString().trim()).toBe("code-verified");
});
