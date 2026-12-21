import { expect, setDefaultTimeout, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = resolve(import.meta.dir, "../..");
const run = resolve(root, "lib/bun/run");
const script = resolve(root, "skills/product-guide/scripts/product-guide.ts");
// 各テストは CLI を子プロセスで起動し、図の配置（ELK）も含む。bun の既定 5 秒では、負荷時や遅い CI で境界に近い。
setDefaultTimeout(30_000);

const COMMIT = "0123456789abcdef0123456789abcdef01234567";

function cli(...args: string[]) {
  const p = Bun.spawnSync([run, "run", script, ...args], {
    stderr: "pipe",
    stdout: "pipe",
  });
  return {
    code: p.exitCode,
    out: p.stdout.toString(),
    err: p.stderr.toString(),
  };
}

const evidence = [
  {
    id: "E1",
    kind: "code-verified",
    commit: COMMIT,
    path: "src/invoice/submit.ts",
    symbol: "submitInvoice",
  },
  { id: "E2", kind: "approved-decision", note: "経理部の承認済み方針" },
  { id: "E3", kind: "unverified" },
];

function model(patch: Record<string, unknown> = {}) {
  return {
    title: "請求書申請ガイド",
    summary: "経理担当者が請求書を申請する手順です。",
    target: { commit: COMMIT, versionName: "v1.2", confirmedOn: "2026-11-13" },
    scope: {
      investigated: ["請求書の申請"],
      notInvestigated: ["請求書の取消"],
    },
    evidence,
    glossary: [{ term: "締め日", meaning: "月次の申請受付の終了日" }],
    unconfirmed: ["承認者の代理設定の有無"],
    conflicts: [
      {
        summary: "上限額の扱いが異なります。",
        code: { text: "上限は 100 万円です。", evidence: ["E1"] },
        decision: { text: "上限は 200 万円とする方針です。", evidence: ["E2"] },
      },
    ],
    features: [
      {
        name: "請求書の申請",
        availability: "available",
        purpose: "請求書を経理へ提出する。",
        operations: ["申請する", "下書き保存"],
        flow: [
          { text: "「申請する」を押す。", evidence: ["E1"] },
          { text: "承認者へ通知される。", evidence: ["E3"] },
        ],
        conditions: [{ text: "締め日前に限る。", evidence: ["E2"] }],
        actions: [{ text: "金額を確認する。", evidence: ["E1"] }],
      },
      {
        name: "自動仕訳",
        availability: "proposed",
        purpose: "仕訳を自動化する。",
        flow: [{ text: "提案中の手順です。", evidence: ["E2"] }],
      },
    ],
    ...patch,
  };
}

// 版つきの文書規則では、食い違いに機能名が要る。
const STRICT = {
  writingRules: "1",
  conflicts: [
    {
      summary: "上限額の扱いが異なります。",
      feature: "請求書の申請",
      code: { text: "上限は 100 万円です。", evidence: ["E1"] },
      decision: { text: "上限は 200 万円とする方針です。", evidence: ["E2"] },
    },
  ],
};

function setup(m: unknown) {
  const dir = mkdtempSync(join(tmpdir(), "product-guide-"));
  const file = join(dir, "model.json");
  writeFileSync(file, JSON.stringify(m));
  return { dir, file, out: join(dir, "out") };
}

function generate(m: unknown, audience: string) {
  const s = setup(m);
  const r = cli("generate", s.file, "--audience", audience, "--out", s.out);
  const html = join(s.out, `${COMMIT}-${audience}`, "index.html");
  return {
    ...s,
    r,
    html,
    text: existsSync(html) ? readFileSync(html, "utf8") : "",
  };
}

test("internal: 比較元なしで単体 HTML を生成し、根拠を辿れる", () => {
  const g = generate(model(), "internal");
  expect(g.r.code).toBe(0);
  expect(g.text).toContain("<ol><li>「申請する」を押す。");
  expect(g.text).toContain("src/invoice/submit.ts");
  expect(g.text).toContain(COMMIT);
  expect(g.text).toContain("請求書の取消");
  expect(g.text).toContain("承認者の代理設定の有無");
  expect(g.text).toContain("上限は 100 万円です。");
  expect(g.text).toContain("上限は 200 万円とする方針です。");
  expect(g.text).not.toMatch(/https?:\/\//);
  expect(g.text).not.toContain("<script");
});

test("同じモデルから同じ出力が得られる", () => {
  const a = generate(model(), "internal");
  const b = generate(model(), "internal");
  expect(a.text).toBe(b.text);
});

test("提案は現行の目次・節に出ず、別枠に隔離される", () => {
  const { text } = generate(model(), "internal");
  const tocEnd = text.indexOf('id="scope"');
  expect(text.slice(0, tocEnd)).not.toContain("自動仕訳");
  expect(text.indexOf("自動仕訳")).toBeGreaterThan(text.indexOf('id="proposed"'));
  expect(text.slice(text.indexOf('id="features"'), text.indexOf('id="proposed"'))).not.toContain(
    "自動仕訳",
  );
});

test("validate は不正なモデルを理由付きで拒否する", () => {
  const bad = (m: unknown, reason: string) => {
    const r = cli("validate", setup(m).file);
    expect(r.code).toBe(1);
    expect(r.err).toContain(reason);
  };
  bad(model({ target: { commit: "abc123", confirmedOn: "2026-11-13" } }), "40 桁");
  bad(
    model({
      target: { commit: COMMIT.toUpperCase(), confirmedOn: "2026-11-13" },
    }),
    "40 桁",
  );
  bad(
    model({
      evidence: [{ ...evidence[0], commit: "f".repeat(40) }, ...evidence.slice(1)],
    }),
    "対象版と一致しません",
  );
  bad(
    model({
      evidence: [{ id: "E1", kind: "code-verified", path: "a.ts" }, ...evidence.slice(1)],
    }),
    "コミット ID が必要",
  );
  bad(
    model({
      features: [{ name: "x", purpose: "y", flow: [{ text: "a", evidence: ["E9"] }] }],
    }),
    "存在しない根拠",
  );
  bad(
    model({
      features: [{ name: "x", purpose: "y", flow: [{ text: "a", evidence: [] }] }],
    }),
    "1 件以上",
  );
  bad(
    model({
      features: [
        {
          name: "x",
          availability: "shipped",
          purpose: "y",
          flow: [{ text: "a", evidence: ["E1"] }],
        },
      ],
    }),
    "提供状況",
  );
  expect(cli("validate", setup(model()).file).code).toBe(0);
});

test("未対応の入力（比較元など）は理由付きでエラーになり、1 つ手前の入力は通る", () => {
  const baseline = cli("validate", setup(model({ compareTo: { commit: COMMIT } })).file);
  expect(baseline.code).toBe(1);
  expect(baseline.err).toContain("model.compareTo: 未対応の項目です");
  const s = setup(model());
  const flag = cli("generate", s.file, "--audience", "internal", "--out", s.out, "--base", "main");
  expect(flag.code).toBe(2);
  expect(flag.err).toContain("未対応または不正な引数: --base");
  expect(existsSync(s.out)).toBe(false);
  const ok = cli("generate", s.file, "--audience", "internal", "--out", s.out);
  expect(ok.code).toBe(0);
});

test("HTML 入力は実行可能な内容として出力されない", () => {
  const payload = '<script>alert(1)</script><img src=x onerror="alert(2)">';
  const m = model({ title: payload, summary: payload });
  m.features[0].name = payload;
  m.features[0].flow[0].text = payload;
  const { text } = generate(m, "internal");
  expect(text).not.toContain("<script>alert");
  expect(text).not.toContain("<img");
  expect(text).toContain("&lt;script&gt;");
});

test("既存の出力先は上書きされず失敗する", () => {
  const g = generate(model(), "internal");
  const before = readFileSync(g.html, "utf8");
  const again = cli("generate", g.file, "--audience", "internal", "--out", g.out);
  expect(again.code).toBe(1);
  expect(again.err).toContain("出力先が既に存在します。上書きしません");
  expect(readFileSync(g.html, "utf8")).toBe(before);
  expect(readdirSync(g.out)).toEqual([`${COMMIT}-internal`]);
});

test("public は根拠・コミット ID・パス・シンボルを出さない", () => {
  const g = generate(model(), "public");
  expect(g.r.code).toBe(0);
  expect(g.text).not.toContain(COMMIT);
  expect(g.text).not.toContain("src/invoice/submit.ts");
  expect(g.text).not.toContain("submitInvoice");
  expect(g.text).not.toContain("<details");
  expect(g.text).toContain("v1.2");
});

test("目次リンクと見出しリンクの飛び先 ID が実在する", () => {
  const { text } = generate(model(), "internal");
  const ids = new Set([...text.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]));
  const hrefs = [...text.matchAll(/href="#([^"]+)"/g)].map((m) => m[1]);
  expect(hrefs.length).toBeGreaterThan(5);
  for (const h of hrefs) expect(ids.has(h)).toBe(true);
  expect(text).toContain('href="#main"'); // スキップリンク
  const toc = text.match(/<nav\b[^>]*>([\s\S]*?)<\/nav>/)?.[1];
  for (const id of ["feature-1", "scope", "unconfirmed", "glossary", "conflicts"]) {
    expect(toc).toContain(`href="#${id}"`);
  }
});

test("必要な対応は手順の前に、例外は図の前に読める", () => {
  const m = model();
  const first = {
    ...m.features[0],
    exceptions: [{ text: "締め日を過ぎたら経理に連絡する。", evidence: ["E2"] }],
  };
  const { r, text } = generate({ ...m, conflicts: [], features: [first] }, "public");
  expect(r.code).toBe(0);
  const actions = text.indexOf("金額を確認する。");
  const exception = text.indexOf(
    '締め日<span class="def">（月次の申請受付の終了日）</span>を過ぎたら経理に連絡する。',
  );
  const steps = text.indexOf("通常の流れ");
  expect(actions).toBeGreaterThan(text.indexOf("請求書を経理へ提出する。"));
  expect(actions).toBeLessThan(steps);
  expect(exception).toBeGreaterThan(steps);
  const diagram = text.indexOf("<h4>流れ図</h4>");
  expect(diagram).toBeGreaterThan(exception);
  expect(diagram).toBeLessThan(text.indexOf("<figure"));
});

test("折りたたみは native の details で、キーボード操作と印刷展開を備える", () => {
  const { text } = generate(model(), "internal");
  expect(text).toContain("<details><summary>根拠を表示</summary>");
  expect(text).toContain(":focus-visible");
  expect(text).toContain("@media print");
  expect(text).toContain("::details-content{content-visibility:visible");
  expect(text).toContain(':target) nav a[href="#feature-1"]');
});

test("外部通信・外部フォントを前提にしない（参照なし）", () => {
  for (const audience of ["internal", "public"]) {
    const { text } = generate(model(), audience);
    expect(text).not.toMatch(/@font-face|@import|url\(|<link|<img|<iframe|src=|https?:/);
    expect(text).toContain('<html lang="ja">');
    expect(text).toMatch(/font:\s*1rem\//);
  }
});

test("状態と注意は文字でも示される（色だけに頼らない）", () => {
  const { text } = generate(model(), "public");
  expect(text).toContain("利用可能");
  expect(text).toContain("提案（現行の機能ではありません）");
  expect(text).toContain("注意");
  expect(text).toContain("未調査");
  expect(text).toContain("確認できていない事項");
});

test("public は自由記述への内部情報の混入を、形式ごとに拒否メッセージ付きで拒否し、1 つ手前は通す", () => {
  const publicFlow = (text: string) => {
    const m = model();
    m.features[0].flow[0].text = text;
    return generate(m, "public");
  };
  // [混入する文, 期待するメッセージ, 境界の 1 つ手前（同じ形式に一致しない）]
  const cases: [string, string, string][] = [
    [
      "src/invoice/submit.ts を参照する。",
      "登録済みの内部情報を含みます（根拠 E1 の path）",
      "src を参照する。",
    ],
    [
      "submitInvoice を呼ぶ。",
      "登録済みの内部情報を含みます（根拠 E1 の symbol）",
      "submit を呼ぶ。",
    ],
    [`版 ${COMMIT} を使う。`, "登録済みの内部情報を含みます（target.commit）", "版 0123 を使う。"],
    [`版 ${"f".repeat(40)} を使う。`, "{40}", `版 ${"f".repeat(41)} を使う。`],
    ["短縮 ID 0123abc を使う。", "{7,39}", "短縮 ID 0123ab を使う。"],
    ["ADR-12 に従う。", "ADR", "ADR に従う。"],
    ["issue 56 を参照。", "issues?", "issue を参照。"],
    ["手順 #56 を参照。", "#", "手順 #タグ を参照。"],
    ["origin/feat/x ブランチ。", "origin", "origin の説明。"],
    ["手順書.md を開く。", "(?:ts|js", "手順書を開く。"],
  ];
  for (const [leak, message, ok] of cases) {
    const g = publicFlow(leak);
    expect(g.r.code, leak).toBe(1);
    expect(g.r.err, leak).toContain("出力.current[0].flow[0].text");
    expect(g.r.err, leak).toContain(message);
    expect(g.r.err, leak).toMatch(/登録済みの内部情報|内部情報の形式/);
    expect(existsSync(g.out), leak).toBe(false);
    expect(publicFlow(ok).r.code, ok).toBe(0);
  }
  // 自由記述以外（用語集・未確認・題名）への混入も、出力上の位置付きで拒否する
  const others: [Record<string, unknown>, string][] = [
    [{ glossary: [{ term: "t", meaning: "submitInvoice のこと" }] }, "出力.glossary[0].meaning"],
    [{ unconfirmed: ["src/invoice/submit.ts の挙動"] }, "出力.unconfirmed[0]"],
    [{ title: `ガイド ${COMMIT}` }, "出力.title"],
  ];
  for (const [patch, where] of others) {
    const g = generate(model(patch), "public");
    expect(g.r.code).toBe(1);
    expect(g.r.err).toContain(where);
    expect(g.r.err).toContain("登録済みの内部情報");
    expect(existsSync(g.out)).toBe(false);
  }
  // internal では同じ内容でも生成できる
  const m = model();
  m.features[0].flow[0].text = "submitInvoice を呼ぶ。";
  expect(generate(m, "internal").r.code).toBe(0);
});

test("public: 登録済みのシンボルは識別子の境界で照合し、短い識別子が通常の文章に紛れても拒否しない", () => {
  // 収集した根拠には `D` や `P` のような 1 文字のシンボルが入る（例: minify 済みの JS）。
  const withSymbols = (text: string) => {
    const m = model({
      evidence: [
        ...evidence,
        {
          id: "AG1",
          kind: "unverified",
          commit: COMMIT,
          path: "dist/a.js",
          symbol: "D",
        },
        {
          id: "AG2",
          kind: "unverified",
          commit: COMMIT,
          path: "dist/a.js",
          symbol: "P",
        },
      ],
    });
    m.features[0].flow[0].text = text;
    return generate(m, "public");
  };
  // 境界の 1 つ手前: `PDF` の中の `D` と `P` は識別子ではないので通る。
  const ok = withSymbols("「PDF で出力」を押す。");
  expect(ok.r.code).toBe(0);
  // 混入: 識別子として単独で現れれば拒否し、メッセージに根拠の ID と項目を出す（値は出さない）。
  for (const text of ["D を押す。", "(D) を押す。"]) {
    const bad = withSymbols(text);
    expect(bad.r.code).toBe(1);
    expect(bad.r.err).toContain(
      "出力.current[0].flow[0].text: 登録済みの内部情報を含みます（根拠 AG1 の symbol）",
    );
    expect(bad.r.err).not.toContain("根拠 AG2");
    expect(existsSync(bad.out)).toBe(false);
  }
  // 英数字・`_`・`$` が続くものは識別子の一部。
  expect(withSymbols("D_ready を押す。").r.code).toBe(0);
  expect(withSymbols("$D を押す。").r.code).toBe(0);
  // 長いシンボルも同じ規則: 前後に識別子の文字が続けば別の語。
  const long = model();
  long.features[0].flow[0].text = "submitInvoiceNow を呼ぶ。";
  expect(generate(long, "public").r.code).toBe(0);
});

test("flow は Dagre の SVG 図になり、手順リスト・文章説明と同じモデルに由来する", () => {
  const { r, text } = generate(model(), "internal");
  expect(r.code).toBe(0);
  const figure = text.slice(text.indexOf("<figure"), text.indexOf("</figure>"));
  expect(figure).toContain("<svg");
  expect(figure).toContain('role="img"');
  expect(figure).toContain("viewBox=");
  // 図の手順は本文の flow と同じ文言・順序
  const first = figure.indexOf("「申請する」を押す。");
  expect(first).toBeGreaterThan(-1);
  expect(figure).not.toContain("承認者へ通知される。"); // 未確認の手順は図に出ない
  // 文章による説明
  expect(figure).toContain("<figcaption");
  expect(figure).toContain("1 件の手順");
  // 提案の flow の図は、提案枠の中だけに出る
  expect(text.slice(0, text.indexOf('id="proposed"'))).not.toContain("提案中の手順です。");
  expect(text.slice(text.indexOf('id="proposed"'))).toContain("<svg");
});

test("図は拡大して読め、手順を番号で識別できる", () => {
  const { text } = generate(model(), "internal");
  const figure = text.slice(text.indexOf("<figure"), text.indexOf("</figure>"));
  expect(figure).toContain('tabindex="0"'); // キーボードでスクロール・拡大表示できる領域
  expect(figure).toContain("1.");
});

test("図は外部通信も script も使わず、public でも内部情報を含めない", () => {
  for (const audience of ["internal", "public"]) {
    const { r, text } = generate(model(), audience);
    expect(r.code).toBe(0);
    expect(text).toContain("<svg");
    expect(text).not.toMatch(/https?:\/\//);
    expect(text).not.toContain("<script");
  }
  const pub = generate(model(), "public").text;
  expect(pub).not.toContain(COMMIT);
  expect(pub).not.toContain("submitInvoice");
});

test("配置に失敗したら明示して失敗し、図を省いた成果物を残さない", () => {
  const m = model();
  m.features[0].flow = Array.from({ length: 31 }, (_, i) => ({
    text: `手順 ${i + 1}`,
    evidence: ["E1"],
  }));
  for (const audience of ["internal", "public"]) {
    const g = generate(m, audience);
    expect(g.r.code).toBe(1);
    expect(g.r.err).toContain("図の配置に失敗");
    expect(g.r.err).toContain("請求書の申請");
    expect(existsSync(g.out)).toBe(false);
  }
});

function nestedModel() {
  const m = model();
  (m.features as unknown[]).push({
    name: "経費精算",
    availability: "available",
    purpose: "経費を精算する。",
    flow: [
      { text: "申請書を作る。", group: ["申請部門"], evidence: ["E1"] },
      {
        text: "上長が確認する。",
        group: ["申請部門", "上長"],
        evidence: ["E1"],
      },
      { text: "経理が支払う。", group: ["経理部"], evidence: ["E2"] },
    ],
  });
  return m;
}

test("図の内部 ID は図の出現順の連番で、機能名や識別子に由来しない", () => {
  const { r, text } = generate(nestedModel(), "internal");
  expect(r.code).toBe(0);
  const ids = [...text.matchAll(/<svg [^>]*aria-labelledby="([^"]+)"/g)].map((x) => x[1]);
  expect(ids).toEqual(["dg1-title", "dg2-title", "dg3-title"]);
  expect(text).not.toMatch(/id="(?:feature|nested)-\d+-flow-title"/);
});

test("public: 図の内部 ID と同じ綴りの短い識別子が根拠にあっても、正当な生成は拒否されない", () => {
  const m = model({
    evidence: [{ ...evidence[0], symbol: "dg1" }, evidence[1], evidence[2]],
  });
  const g = generate(m, "public");
  expect(g.r.code).toBe(0);
  expect(g.text).toContain('aria-labelledby="dg1-title"');
});

test("図の読み上げ名は機能名と図の種類を含み、外形は描いたすべての枠・矢印を含む", () => {
  for (const m of [model(), nestedModel()]) {
    const { r, text } = generate(m, "internal");
    expect(r.code).toBe(0);
    for (const [svg] of text.matchAll(/<svg [^>]*>[\s\S]*?<\/svg>/g)) {
      expect(svg).toMatch(/<title id="dg\d+-title">.+の流れ図<\/title>/);
      const [x, y, w, h] = svg
        .match(/viewBox="([^"]+)"/)![1]
        .split(" ")
        .map(Number);
      for (const [, px, py] of svg.matchAll(/(?:\s|^|")(-?[\d.]+),(-?[\d.]+)(?=[\s"])/g)) {
        expect(Number(px)).toBeGreaterThanOrEqual(x);
        expect(Number(px)).toBeLessThanOrEqual(x + w);
        expect(Number(py)).toBeGreaterThanOrEqual(y);
        expect(Number(py)).toBeLessThanOrEqual(y + h);
      }
      for (const [, rx, ry, rw, rh] of svg.matchAll(
        /<rect x="(-?[\d.]+)" y="(-?[\d.]+)" width="([\d.]+)" height="([\d.]+)"/g,
      )) {
        expect(Number(rx) + Number(rw)).toBeLessThanOrEqual(x + w);
        expect(Number(ry) + Number(rh)).toBeLessThanOrEqual(y + h);
      }
    }
  }
});

test("業務区分の枠が深くなっても短い区分名の流れ図は 320px の画面に収まる", () => {
  for (const depth of [1, 2, 3, 4]) {
    const group = ["窓口", "返却担当", "受付", "照合"].slice(0, depth);
    const f = model().features[0];
    const flow = [{ text: "担当者が貸出記録と書名を照合します。", group, evidence: ["E1"] }];
    const g = generate(model({ features: [{ ...f, flow }] }), "public");
    expect(g.r.code).toBe(0);
    const width = Number(g.text.match(/<svg [^>]* width="([\d.]+)"/)?.[1]);
    expect(width).toBeGreaterThan(0);
    expect(width).toBeLessThanOrEqual(262); // 本文の左右 40px と図の枠・余白 18px を除く
  }
});

test("入れ子の業務区分を持つ flow は ELK.js の SVG 図になり、文章説明も同じモデルに由来する", () => {
  const { r, text } = generate(nestedModel(), "internal");
  expect(r.code).toBe(0);
  const start = text.indexOf("経費精算の流れ図");
  const figure = text.slice(text.lastIndexOf("<figure", start), text.indexOf("</figure>", start));
  expect(figure).toContain("<svg");
  expect(figure).toContain('class="group"');
  for (const s of [
    "申請書を作る。",
    "上長が確認する。",
    "経理が支払う。",
    "申請部門",
    "上長",
    "経理部",
  ])
    expect(figure).toContain(s);
  // 手順リストにも区分が文字で出る
  expect(text).toContain("申請部門 / 上長");
  expect(figure).toContain("<figcaption");
  expect(figure).toContain("3 件の手順");
  expect(figure).toContain("経理部");
  expect(figure).not.toContain("stroke-dasharray");
  expect(figure).not.toContain("url(");
  // 区分のない既存の flow は Dagre のまま（group クラスを持たない）
  expect(text.slice(0, start)).not.toContain('class="group"');
});

test("入れ子の図も外部通信・script なしで、public に内部情報を含めない", () => {
  for (const audience of ["internal", "public"]) {
    const { r, text } = generate(nestedModel(), audience);
    expect(r.code).toBe(0);
    expect(text).not.toMatch(/https?:\/\//);
    expect(text).not.toContain("<script");
    expect(text).not.toContain("url(");
  }
  const m = nestedModel();
  (m.features as any)[2].flow[0].group = ["src/billing.ts"];
  const g = generate(m, "public");
  expect(g.r.code).toBe(1);
  expect(g.r.err).toContain("出力.current[1].flow[0].group[0]: 内部情報の形式");
  expect(existsSync(g.out)).toBe(false);
});

test("不正な group は理由付きで失敗する", () => {
  for (const bad of [[], [""], "経理部", [1]]) {
    const m = nestedModel();
    (m.features as any)[2].flow[0].group = bad;
    const s = setup(m);
    const r = cli("validate", s.file);
    expect(r.code).toBe(1);
    expect(r.err).toContain("group");
  }
});

test("入れ子の配置に失敗したら明示して失敗し、図を省いた成果物を残さない", () => {
  const m = nestedModel();
  (m.features as any)[2].flow[0].group = ["a", "b", "c", "d", "e"]; // 深さ上限を超える
  for (const audience of ["internal", "public"]) {
    const g = generate(m, audience);
    expect(g.r.code).toBe(1);
    expect(g.r.err).toContain("図の配置に失敗");
    expect(g.r.err).toContain("経費精算");
    expect(existsSync(g.out)).toBe(false);
  }
});

test("根拠区分と提供状況は別の軸で、同じ文書に複数の提供状況が混在する", () => {
  const m = model();
  (m.features as unknown[]).push(
    {
      name: "開発中の機能",
      availability: "in-development",
      purpose: "p",
      flow: [{ text: "手順", evidence: ["E1"] }],
    },
    {
      name: "状態未指定の機能",
      purpose: "p",
      flow: [{ text: "手順", evidence: ["E3"] }],
    },
  );
  for (const audience of ["internal", "public"]) {
    const { text } = generate(m, audience);
    const current = text.slice(text.indexOf('id="features"'), text.indexOf('id="proposed"'));
    for (const label of ["利用可能", "開発中", "不明"]) expect(current).toContain(label);
    expect(current).not.toContain("提案");
    expect(text).toContain("未調査");
  }
});

test("矛盾は、コード側と業務判断側の両方の根拠参照付きで表示される", () => {
  const { text } = generate(model(), "internal");
  const block = text.slice(text.indexOf('id="conflicts"'), text.indexOf('id="proposed"'));
  expect(block).toContain("<code>E1</code>");
  expect(block).toContain("src/invoice/submit.ts");
  expect(block).toContain("<code>E2</code>");
  expect(block).toContain("経理部の承認済み方針");
});

test("validate は根拠のない code-verified と、根拠区分の合わない矛盾を拒否する", () => {
  const bad = (m: unknown, reason: string) => {
    const r = cli("validate", setup(m).file);
    expect(r.code).toBe(1);
    expect(r.err).toContain(reason);
  };
  bad(
    model({
      evidence: [{ id: "E1", kind: "code-verified", commit: COMMIT }, ...evidence.slice(1)],
    }),
    "ファイルパスが必要",
  );
  const conflict = (code: string, decision: string) => ({
    conflicts: [
      {
        summary: "s",
        code: { text: "c", evidence: [code] },
        decision: { text: "d", evidence: [decision] },
      },
    ],
  });
  bad(model(conflict("E3", "E2")), "code-verified の根拠が必要");
  bad(model(conflict("E1", "E9")), "存在しない根拠");
});

const BASE = "fedcba9876543210fedcba9876543210fedcba98";
const cmpEvidence = [
  ...evidence,
  {
    id: "B1",
    kind: "code-verified",
    version: "baseline",
    commit: BASE,
    path: "src/old.ts",
  },
];
function cmp(changes: unknown[], patch: Record<string, unknown> = {}) {
  return model({
    baseline: { commit: BASE, versionName: "v1.1", confirmedOn: "2026-10-01" },
    evidence: cmpEvidence,
    changes,
    ...patch,
  });
}
const change = (status: string, feature: string, ev: string[]) => ({
  feature,
  status,
  who: "経理担当者に",
  summary: `${feature}が${status}されます。`,
  action: `${feature}の確認が必要です。`,
  evidence: ev,
});
const allChanges = () => [
  change("added", "一括申請", ["E1"]),
  change("changed", "請求書の申請", ["E1", "B1"]),
  change("removed", "FAX 申請", ["B1"]),
  change("unchanged", "下書き保存", ["E1"]),
];

test("比較元ありで、追加・変更・削除・変更なしが誰に何が変わるかと必要な対応の形で出る", () => {
  const dir = (a: string) => `${COMMIT}-vs-${BASE}-${a}`;
  const s = setup(cmp(allChanges()));
  expect(cli("generate", s.file, "--audience", "internal", "--out", s.out).code).toBe(0);
  const text = readFileSync(join(s.out, dir("internal"), "index.html"), "utf8");
  for (const l of [
    "前回からの変更点",
    "追加",
    "変更",
    "削除",
    "変更なし",
    "誰に何が変わるか",
    "必要な対応",
  ])
    expect(text).toContain(l);
  expect(text).toContain("FAX 申請");
  expect(text).toContain("（比較元）");
  expect(text).toContain("src/old.ts");
  // 再実行は上書きせず失敗、対象版のみの出力とは別名
  const retry = cli("generate", s.file, "--audience", "internal", "--out", s.out);
  expect(retry.code).toBe(1);
  expect(retry.err).toContain("出力先が既に存在します。上書きしません");
  expect(readdirSync(s.out)).toEqual([dir("internal")]);
});

test("比較元なしでは変更点の節が出ない", () => {
  expect(generate(model(), "internal").text).not.toContain("前回からの変更点");
});

test("根拠の版の不一致は validate が拒否する", () => {
  const bad = (m: unknown, reason: string) => {
    const r = cli("validate", setup(m).file);
    expect(r.code).toBe(1);
    expect(r.err).toContain(reason);
  };
  bad(cmp([change("added", "x", ["B1"])]), "対象版の根拠が必要");
  bad(cmp([change("removed", "x", ["E1"])]), "比較元の根拠が必要");
  bad(cmp([change("changed", "x", ["E1"])]), "比較元の根拠が必要");
  bad(cmp([change("added", "x", ["E1", "B1"])]), "比較元の根拠は使えません");
  bad(
    cmp(allChanges(), {
      evidence: [...evidence, { ...cmpEvidence[3], commit: COMMIT }],
    }),
    "比較元と一致しません",
  );
  bad(
    cmp(allChanges(), {
      features: [{ name: "x", purpose: "y", flow: [{ text: "a", evidence: ["B1"] }] }],
    }),
    "比較元のものです",
  );
  bad(model({ changes: allChanges() }), "baseline");
  bad(cmp([]), "1 件以上");
  expect(cli("validate", setup(cmp(allChanges())).file).code).toBe(0);
});

test("public の比較版にもコミット ID・パスは出ず、混入は拒否される", () => {
  const s = setup(cmp(allChanges()));
  expect(cli("generate", s.file, "--audience", "public", "--out", s.out).code).toBe(0);
  const text = readFileSync(join(s.out, `${COMMIT}-vs-${BASE}-public`, "index.html"), "utf8");
  expect(text).toContain("前回からの変更点");
  expect(text).toContain("v1.1");
  for (const x of [COMMIT, BASE, "src/old.ts", "<details"]) expect(text).not.toContain(x);
  const leaky = setup(cmp([{ ...change("added", "x", ["E1"]), summary: `比較元 ${BASE} から` }]));
  const refused = cli("generate", leaky.file, "--audience", "public", "--out", leaky.out);
  expect(refused.code).toBe(1);
  expect(refused.err).toContain(
    "出力.changes[0].summary: 登録済みの内部情報を含みます（baseline.commit）",
  );
  expect(existsSync(leaky.out)).toBe(false);
  // 境界の 1 つ手前: 比較元の ID の一部（短縮の 6 桁）だけなら、同じ位置でも通る。
  const near = setup(
    cmp([
      {
        ...change("added", "x", ["E1"]),
        summary: `比較元 ${BASE.slice(0, 6)} から`,
      },
    ]),
  );
  expect(cli("generate", near.file, "--audience", "public", "--out", near.out).code).toBe(0);
});

test("public: 出力全体（本文・属性・コメント・title・ID）に禁止情報が出ない", () => {
  const m = model({
    evidence: [
      { ...evidence[0], note: "内部メモ-SECRETNOTE" },
      { ...evidence[1], note: "ADR-7 の判断" },
      evidence[2],
    ],
  });
  const g = generate(m, "public");
  expect(g.r.code).toBe(0);
  for (const s of [COMMIT, "src/", "submit.ts", "submitInvoice", "SECRETNOTE", "ADR-7", "<!--"])
    expect(g.text).not.toContain(s);
  expect(g.text).not.toMatch(/\b[0-9a-f]{7,40}\b/);
  expect(g.text).not.toMatch(/<script|<link|<meta http|data:/);
  expect(readdirSync(join(g.out, `${COMMIT}-public`))).toEqual(["index.html"]);
});

test("public: 公開操作名への混入は漏洩の検査で、未知の項目は validate で拒否する。internal では操作名と根拠が別々に出る", () => {
  // 公開操作名にシンボル名が入ると、漏洩の検査が位置付きで拒否する。
  const ops = model();
  ops.features[0].operations = ["submitInvoice"];
  const leaked = generate(ops, "public");
  expect(leaked.r.code).toBe(1);
  expect(leaked.r.err).toContain(
    "出力.current[0].operations[0]: 登録済みの内部情報を含みます（根拠 E1 の symbol）",
  );
  expect(existsSync(leaked.out)).toBe(false);
  // 未知の項目は、漏洩の検査より前の validate が拒否する（投影されないので、埋め込みの経路にならない）。
  const unknown = generate(model({ embedded: { path: "src/a.ts" } }), "public");
  expect(unknown.r.code).toBe(1);
  expect(unknown.r.err).toContain("embedded");
  expect(unknown.r.err).toContain("未対応の項目です");
  expect(unknown.r.err).not.toContain("登録済みの内部情報");
  expect(existsSync(unknown.out)).toBe(false);
  // 境界の 1 つ手前: 公開操作名が通常の表記なら通る。
  expect(generate(model(), "public").r.code).toBe(0);
  const g = generate(model(), "internal");
  expect(g.text).toContain("申請する");
  expect(g.text).toContain("submitInvoice");
});

test("既知の限界: 拡張子形式を含む通常の文章も public では誤検知して拒否される", () => {
  const m = model();
  m.features[0].flow[0].text = "手順書.md を開く。";
  const g = generate(m, "public");
  expect(g.r.code).toBe(1);
  expect(g.r.err).toContain("出力.current[0].flow[0].text: 内部情報の形式");
  expect(g.r.err).toContain("(?:ts|js");
  expect(existsSync(g.out)).toBe(false);
  expect(generate(m, "internal").r.code).toBe(0);
  // 境界の 1 つ手前: 拡張子のない書き方なら通る。
  m.features[0].flow[0].text = "手順書を開く。";
  expect(generate(m, "public").r.code).toBe(0);
});

// ---- #74: 実文の fixture と、表示の磨き込み（実ブラウザでの確認は docs/verification.md） ----
const FIXTURE = JSON.parse(
  readFileSync(resolve(root, "tests/fixtures/product-guide-model.json"), "utf8"),
);
const FIXTURE_COMMIT = FIXTURE.target.commit as string;

function generateFixture(audience: string) {
  const s = setup(FIXTURE);
  const r = cli("generate", s.file, "--audience", audience, "--out", s.out);
  const html = join(s.out, `${FIXTURE_COMMIT}-${audience}`, "index.html");
  return { ...s, r, text: existsSync(html) ? readFileSync(html, "utf8") : "" };
}

test("実文の fixture: internal と public の両方が生成でき、public に内部情報・実行可能な内容がない", () => {
  const i = generateFixture("internal");
  const p = generateFixture("public");
  expect(i.r.code).toBe(0);
  expect(p.r.code).toBe(0);
  expect(i.text).toContain("src/loan/request.ts");
  for (const s of [FIXTURE_COMMIT, "src/loan", "requestLoan", "returnItem", "extendLoan"])
    expect(p.text).not.toContain(s);
  for (const t of [i.text, p.text]) expect(t).not.toMatch(/<script|<meta http|url\(|https?:\/\//);
  // 長い見出しは省略せず、目次と本文の両方に出る。提案は現行の節に出ない。
  const long = FIXTURE.features[2].name as string;
  expect(p.text.split(long).length - 1).toBeGreaterThanOrEqual(2);
  expect(p.text.slice(0, p.text.indexOf('id="proposed"'))).not.toContain("備品の自動予約");
  expect(p.text).toContain("<svg");
});

test("読みやすさ: 本文 1rem 以上・行長の上限・目次固定の下限幅・日本語の折返しを CSS で指定する", () => {
  const { text } = generateFixture("public");
  expect(text).toMatch(/font:1rem\/1\.85 /);
  expect(text).toContain("main{max-width:42rem;");
  // 固定の目次(14rem)と本文(42rem)が重ならない幅からだけ固定する。
  expect(text).toContain("@media screen and (min-width:88rem){nav{position:fixed");
  expect(text).toContain("word-break:auto-phrase");
  expect(text).toContain("overflow-wrap:anywhere");
});

test("入れ子の図: 区分をまたいで往復する流れは、連続する手順ごとに別の枠になる", () => {
  // fixture の 3 手順目は未確認で、間にあると流れ図が出ない。確認済みの根拠に差し替えて、往復する流れだけを見る。
  const m = structuredClone(FIXTURE);
  m.features[0].flow[2].evidence = m.features[0].flow[1].evidence;
  const s = setup(m);
  expect(cli("generate", s.file, "--audience", "public", "--out", s.out).code).toBe(0);
  const text = readFileSync(join(s.out, `${FIXTURE_COMMIT}-public`, "index.html"), "utf8");
  // 「備品を借りる」の流れは 社員 → 上長 → 社員。同じ区分でも離れた手順は別の枠。
  const feature = text.slice(text.indexOf('id="feature-1"'), text.indexOf('id="feature-2"'));
  expect(feature.match(/<g class="group">/g)?.length).toBe(3);
  expect(feature.match(/>社員<\/text>/g)?.length).toBe(2);
});

// ---- validate / generate の境界値（拒否メッセージと、1 つ手前の通る対比） ----
const rejects = (m: unknown, reason: string) => {
  const r = cli("validate", setup(m).file);
  expect(r.code, reason).toBe(1);
  expect(r.err, reason).toContain(reason);
};
const accepts = (m: unknown) => {
  const r = cli("validate", setup(m).file);
  // 既定の model() の食い違いは機能名を持たないので、その警告だけは許す。
  expect(r.err.split("\n").filter((l) => l && !l.includes("conflicts[0].feature"))).toEqual([]);
  expect(r.code).toBe(0);
};

test("changes は status ごとに必要な版の根拠を要求し、満たせば通る", () => {
  const one = (status: string, ev: string[]) =>
    cmp([change(status, status === "removed" ? "FAX 申請" : "請求書の申請", ev)]);
  rejects(one("added", ["B1"]), "追加には対象版の根拠が必要です");
  rejects(one("added", ["E1", "B1"]), "追加に比較元の根拠は使えません");
  rejects(one("removed", ["E1"]), "削除には比較元の根拠が必要です");
  rejects(one("removed", ["E1", "B1"]), "削除に対象版の根拠は使えません");
  rejects(one("changed", ["E1"]), "変更には比較元の根拠が必要です");
  rejects(one("changed", ["B1"]), "変更には対象版の根拠が必要です");
  rejects(one("moved", ["E1"]), "変更の種別は");
  accepts(one("added", ["E1"]));
  accepts(one("removed", ["B1"]));
  accepts(one("changed", ["E1", "B1"]));
  accepts(one("unchanged", ["B1"]));
});

test("changes は同じ機能に異なる変更状態を指定すると順序にかかわらず拒否する", () => {
  const added = change("added", "一括申請", ["E1"]);
  const removed = change("removed", "一括申請", ["B1"]);
  const reason = "機能「一括申請」の変更状態が矛盾しています";
  rejects(cmp([added, removed]), reason);
  rejects(cmp([removed, added]), reason);
  rejects(cmp([added, change("changed", "一括申請", ["B1", "E1"])]), reason);
  accepts(cmp([added, { ...added, who: "管理者に" }]));
});

test("機能名の空白差で重複や変更状態の矛盾を見逃さない", () => {
  const f = model().features[0];
  const other = { ...f, name: "　請求書の申請 " };
  rejects(model({ features: [f, other] }), "機能名「請求書の申請」が重複しています");
  const added = change("added", "一括 申請", ["E1"]);
  const removed = change("removed", "一括 \t申請 ", ["B1"]);
  rejects(cmp([added, removed]), "機能「一括 申請」の変更状態が矛盾しています");
  accepts(cmp([change("added", "一括申請", ["E1"]), removed]));
});

test("changes は現行機能の削除を拒否し、削除後の同名の提案は許す", () => {
  rejects(
    cmp([change("removed", "請求書の申請", ["B1"])]),
    "現行の機能「請求書の申請」は削除として載せられません",
  );
  accepts(cmp([change("removed", "FAX 申請", ["B1"])]));
  accepts(cmp([change("removed", "自動仕訳", ["B1"])]));
});

test("比較元が対象版と同じコミットなら拒否し、1 文字違えば通る", () => {
  const withBase = (commit: string) =>
    cmp(allChanges(), {
      baseline: { commit, confirmedOn: "2026-10-01" },
      evidence: [...evidence, { ...cmpEvidence[3], commit }],
    });
  rejects(withBase(COMMIT), "比較元が対象版と同じです");
  accepts(withBase(`${COMMIT.slice(0, 39)}8`));
});

const manySteps = (n: number, group?: string[]) =>
  Array.from({ length: n }, (_, i) => ({
    text: `手順 ${i + 1}`,
    evidence: ["E1"],
    ...(group ? { group } : {}),
  }));

test("手順数の上限 MAX_STEPS は 30 件まで通り、31 件で拒否される（単純・入れ子とも）", () => {
  for (const group of [undefined, ["区分"]]) {
    const at = (n: number) => {
      const m = model();
      m.features[0].flow = manySteps(n, group);
      return generate(m, "internal");
    };
    expect(at(30).r.code).toBe(0);
    const over = at(31);
    expect(over.r.code).toBe(1);
    expect(over.r.err).toContain("手順が 30 件を超え");
    expect(over.r.err).toContain("請求書の申請");
    expect(existsSync(over.out)).toBe(false);
  }
});

test("業務区分の深さ MAX_GROUP_DEPTH は 4 段まで通り、5 段で拒否される", () => {
  const at = (depth: number) => {
    const m = model();
    m.features[0].flow = manySteps(2, ["a", "b", "c", "d", "e"].slice(0, depth));
    return generate(m, "internal");
  };
  expect(at(4).r.code).toBe(0);
  const over = at(5);
  expect(over.r.code).toBe(1);
  expect(over.r.err).toContain("業務区分の入れ子が 4 段を超え");
  expect(existsSync(over.out)).toBe(false);
});

// ---- 提案の機能は変更点（現行の変更）に載らない ----
test("proposed の機能は removed 以外の changes に載せられず、現行の機能なら通る", () => {
  const proposed = "自動仕訳"; // model() で availability: proposed
  const reason = "proposed のため";
  rejects(cmp([change("added", proposed, ["E1"])]), reason);
  rejects(cmp([change("changed", proposed, ["E1", "B1"])]), reason);
  rejects(cmp([change("unchanged", proposed, ["E1"])]), reason);
  accepts(cmp([change("removed", proposed, ["B1"])]));
  accepts(cmp([change("added", "請求書の申請", ["E1"])]));
});

// ---- 出力先の作成 ----
const dirPerm = (dir: string, mode: number) => chmodSync(dir, mode);

test("出力先を作れない理由は実際のエラーで報告し、既存扱いにしない", () => {
  const s = setup(model());
  writeFileSync(s.out, "file"); // --out が通常ファイル
  const underFile = cli("generate", s.file, "--audience", "internal", "--out", join(s.out, "sub"));
  expect(underFile.code).toBe(1);
  expect(underFile.err).toContain("出力先を作成できません");
  expect(underFile.err).not.toContain("既に存在");
  expect(readFileSync(s.out, "utf8")).toBe("file");
});

test.skipIf(process.getuid?.() === 0)(
  "親ディレクトリが書込み不可なら権限エラーを報告し、何も残さない",
  () => {
    const s = setup(model());
    mkdirSync(s.out);
    dirPerm(s.out, 0o555);
    try {
      const r = cli("generate", s.file, "--audience", "internal", "--out", s.out);
      expect(r.code).toBe(1);
      expect(r.err).toContain("EACCES");
      expect(r.err).not.toContain("既に存在");
      expect(readdirSync(s.out)).toEqual([]);
    } finally {
      dirPerm(s.out, 0o755);
    }
    // 対比: 書込み可なら通り、同じ出力先の再実行は「既に存在」で拒否される
    expect(cli("generate", s.file, "--audience", "internal", "--out", s.out).code).toBe(0);
    const again = cli("generate", s.file, "--audience", "internal", "--out", s.out);
    expect(again.code).toBe(1);
    expect(again.err).toContain("既に存在");
  },
);

test("検査や描画に失敗したら、存在しない親ディレクトリも作らない", () => {
  const m = model();
  m.features[0].flow[0].text = "submitInvoice を呼ぶ。";
  const s = setup(m);
  const deep = join(s.dir, "a", "b");
  const r = cli("generate", s.file, "--audience", "public", "--out", deep);
  expect(r.code).toBe(1);
  expect(r.err).toContain("登録済みの内部情報を含みます");
  expect(existsSync(join(s.dir, "a"))).toBe(false);
  const bad = model();
  bad.features[0].flow = manySteps(31);
  const broken = cli("generate", setup(bad).file, "--audience", "internal", "--out", deep);
  expect(broken.code).toBe(1);
  expect(broken.err).toContain("図の配置に失敗");
  expect(existsSync(join(s.dir, "a"))).toBe(false);
});

test("public: 固定の項目（audience・根拠区分など）は検査せず、短いシンボルでも生成できる。自由記述の混入は引き続き拒否する", () => {
  const short = model({
    evidence: [{ ...evidence[0], symbol: "i" }, ...evidence.slice(1)],
  });
  const ok = generate(short, "public");
  expect(ok.r.code).toBe(0);
  expect(ok.text).not.toContain("src/invoice/submit.ts");
  // 対比: 同じシンボルでも、自由記述に含まれていれば拒否する。
  short.features[0].flow[0].text = "i を押す。";
  const bad = generate(short, "public");
  expect(bad.r.code).toBe(1);
  expect(bad.r.err).toContain("出力.current[0].flow[0].text: 登録済みの内部情報を含みます");
  expect(bad.r.err).not.toContain("出力.audience");
  expect(bad.r.err).not.toContain("kinds");
});

test("public: 固定の列挙値だけを走査から除き、同じ語を自由記述に書けば拒否する", () => {
  const flow = model({ evidence: [{ ...evidence[0], symbol: "flow" }, ...evidence.slice(1)] });
  expect(generate(flow, "public").r.code).toBe(0);
  const ev = [{ ...evidence[0], symbol: "added" }, ...evidence.slice(1), cmpEvidence[3]];
  const c = { ...change("added", "一括申請", ["E1"]), summary: "一括申請を足します。" };
  const ok = setup(cmp([c], { evidence: ev }));
  expect(cli("generate", ok.file, "--audience", "public", "--out", ok.out).code).toBe(0);
  const bad = setup(cmp([{ ...c, summary: "added を足します。" }], { evidence: ev }));
  const r = cli("generate", bad.file, "--audience", "public", "--out", bad.out);
  expect(r.code).toBe(1);
  expect(r.err).toContain("出力.changes[0].summary: 登録済みの内部情報を含みます");
  expect(r.err).not.toContain("出力.changes[0].status");
});

test("confirmedOn は形式だけでなく実在する日付として検証する", () => {
  const validate = (confirmedOn: string) =>
    cli(
      "validate",
      setup(model({ target: { commit: COMMIT, versionName: "v1.2", confirmedOn } })).file,
    );
  // 形式は合っていても、存在しない日付は拒否する（月・日の範囲、月末、うるう日）。
  for (const bad of ["2026-13-45", "2026-02-30", "2026-04-31", "2026-02-29", "2026-00-10"]) {
    const r = validate(bad);
    expect(r.code, bad).toBe(1);
    expect(r.err, bad).toContain("confirmedOn");
    expect(r.err, bad).toContain("実在する日付");
  }
  // 境界の 1 つ手前: 月末の最終日と、うるう年のうるう日は通る。
  for (const ok of ["2026-02-28", "2026-04-30", "2024-02-29"])
    expect(validate(ok).code, ok).toBe(0);
});

// ---- 根拠の表示（ADR 0010） ----
const KIND_WORDS = ["コードで確認", "承認済み判断", "推測", "未確認"];
const closing = (text: string) =>
  text.slice(text.indexOf('id="unconfirmed"'), text.indexOf('id="glossary"'));
const bodyOf = (text: string) => text.replace(closing(text), "");

test("public: 根拠区分の語・根拠の節・SVG の根拠ラベルと破線が出ない", () => {
  const { r, text } = generate(model(), "public");
  expect(r.code).toBe(0);
  for (const w of KIND_WORDS) expect(text).not.toContain(w);
  expect(text).not.toContain("根拠");
  expect(text).not.toContain("<details");
  expect(text).not.toContain("stroke-dasharray");
  expect(text).not.toContain('class="badge">コード');
});

test("internal: 根拠は折りたたみで残り、図には根拠ラベルも破線もない", () => {
  const { text } = generate(model(), "internal");
  expect(text).toContain("<details><summary>根拠を表示</summary>");
  expect(text).toContain("コードで確認");
  const figure = text.slice(text.indexOf("<figure"), text.indexOf("</figure>"));
  expect(figure).not.toContain("コードで確認");
  expect(figure).not.toContain("stroke-dasharray");
});

test("推測と未確認の主張は本文と図に出ず、巻末に平文で出る（internal・public とも）", () => {
  for (const audience of ["internal", "public"]) {
    const { text } = generate(model(), audience);
    const rest = closing(text);
    expect(bodyOf(text)).not.toContain("承認者へ通知される。");
    expect(rest).toContain("承認者へ通知される。");
    expect(rest).not.toContain("badge");
    expect(rest).not.toContain("<details");
  }
});

test("区分が混在する主張は、確認した根拠が 1 件でもあれば本文に残る", () => {
  const m = model({
    evidence: [...evidence, { id: "E4", kind: "inferred" }],
    features: [
      {
        name: "請求書の申請",
        purpose: "請求書を提出する。",
        flow: [
          { text: "混在の手順。", evidence: ["E3", "E1"] },
          { text: "推測だけの手順。", evidence: ["E4"] },
        ],
      },
    ],
  });
  for (const audience of ["internal", "public"]) {
    const { text } = generate(m, audience);
    expect(bodyOf(text)).toContain("混在の手順。");
    expect(closing(text)).not.toContain("混在の手順。");
    expect(bodyOf(text)).not.toContain("推測だけの手順。");
    expect(closing(text)).toContain("推測だけの手順。");
  }
});

test("承認済み判断だけの主張は確認した事実として本文に残る", () => {
  const { text } = generate(model(), "public");
  expect(bodyOf(text)).toContain("締め日前に限る。");
  expect(closing(text)).not.toContain("締め日前に限る。");
});

test("全手順が外れた機能は、目的と注記を残し、図を出さない", () => {
  const m = model({
    features: [
      {
        name: "請求書の申請",
        purpose: "請求書を提出する。",
        flow: [{ text: "未確認の手順。", evidence: ["E3"] }],
      },
    ],
  });
  for (const audience of ["internal", "public"]) {
    const { r, text } = generate(m, audience);
    expect(r.code).toBe(0);
    const feature = text.slice(text.indexOf('id="feature-1"'), text.indexOf('id="conflicts"'));
    expect(feature).toContain("請求書を提出する。");
    expect(feature).toContain("確認できた手順はありません");
    expect(feature).not.toContain("<figure");
    expect(feature).not.toContain("未確認の手順。");
    expect(closing(text)).toContain("未確認の手順。");
  }
});

test("比較版: 確認できない変更点は本文から外れて巻末へ移り、public に根拠の語が出ない", () => {
  const m = cmp(
    [
      change("added", "一括申請", ["E1"]),
      {
        ...change("changed", "請求書の申請", ["E3", "B2"]),
        summary: "確認できない変更です。",
      },
      {
        ...change("changed", "下書き保存", ["E1", "B1"]),
        summary: "混在の変更です。",
      },
    ],
    {
      evidence: [...cmpEvidence, { id: "B2", kind: "unverified", version: "baseline" }],
    },
  );
  const s = setup(m);
  expect(cli("generate", s.file, "--audience", "public", "--out", s.out).code).toBe(0);
  const text = readFileSync(join(s.out, `${COMMIT}-vs-${BASE}-public`, "index.html"), "utf8");
  for (const w of KIND_WORDS) expect(text).not.toContain(w);
  expect(bodyOf(text)).toContain("一括申請がadded");
  expect(bodyOf(text)).toContain("混在の変更です。");
  expect(bodyOf(text)).not.toContain("確認できない変更です。");
  expect(closing(text)).toContain("確認できない変更です。");
});

// ---- 文書規則 ----
const ok60 = "あ".repeat(60) + "。";
const ng61 = "あ".repeat(61) + "。";
const withSummary = (summary: string, rules = true) => model({ summary, ...(rules ? STRICT : {}) });

test("文書規則: 版ありは 60 字を通し 61 字をエラーにする", () => {
  const s60 = setup(withSummary(ok60));
  expect(cli("validate", s60.file).code).toBe(0);
  const s61 = setup(withSummary(ng61));
  const r = cli("validate", s61.file);
  expect(r.code).toBe(1);
  expect(r.err).toContain("model.summary");
  expect(r.err).toContain("61");
});

test("文書規則: 全角 1・半角英数 0.5 で数える", () => {
  const half = "a".repeat(120) + "。"; // 60 字
  expect(cli("validate", setup(withSummary(half)).file).code).toBe(0);
  rejects(withSummary("a".repeat(121) + "。"), "model.summary: 1 文が 60.5 字です");
});

test("文書規則: 版なしは同じ違反でも生成でき、警告が出る", () => {
  const g = generate(withSummary(ng61, false), "internal");
  expect(g.r.code).toBe(0);
  expect(g.r.err).toContain("警告");
  expect(g.r.err).toContain("model.summary");
  expect(cli("validate", setup(withSummary(ng61, false)).file).err).toContain("警告");
});

test("文書規則: 版の値は 1 と 2 のみ", () => {
  accepts(visualModel({ writingRules: "1" }));
  accepts(visualModel());
  rejects(
    visualModel({ writingRules: "3" }),
    'model.writingRules: 規則の版は "1" / "2" のみ対応です',
  );
});

test("文書規則: 曖昧語は執筆した文章だけで検出する", () => {
  for (const [sentence, word] of [
    ["適宜、設定を確認する。", "適宜"],
    ["基本的に使う。", "基本的に"],
    ["遅れる場合がある。", "場合がある"],
    ["請求書などを送る。", "など"],
  ] as const)
    rejects(withSummary(sentence), `model.summary: 曖昧語「${word}」があります`);
  // 括弧・引用符・操作名・用語は除外。括弧内の句点で文は分かれない。
  const good = model({
    ...STRICT,
    summary: "画面に「適宜。など」と出る。`など` は識別子です。",
    glossary: [{ term: "基本的に", meaning: "用語の定義です。" }],
    features: [
      {
        name: "請求書の申請",
        purpose: "「申請など」を押す。",
        operations: ["申請など"],
        flow: [{ text: "申請などを押す。基本的にを確認する。", evidence: ["E1"] }],
      },
    ],
  });
  expect(cli("validate", setup(good).file).err).toBe("");
});

test("文書規則: 表記ゆれを検出する", () => {
  const m = (text: string) =>
    model({
      ...STRICT,
      glossary: [{ term: "ユーザー", meaning: "利用者です。" }],
      features: [
        {
          name: "請求書の申請",
          purpose: "目的です。",
          flow: [{ text, evidence: ["E1"] }],
        },
      ],
    });
  const r = cli("validate", setup(m("ユーザが押す。")).file);
  expect(r.code).toBe(1);
  expect(r.err).toContain("ユーザー");
  expect(cli("validate", setup(m("ユーザーが押す。")).file).code).toBe(0);
});

test("文書規則: 空白を含む用語の直後の空白を表記ゆれと見なさない", () => {
  const m = model({
    ...STRICT,
    glossary: [{ term: "release PR", meaning: "次の版の PR です。" }],
    features: [
      {
        name: "請求書の申請",
        purpose: "目的です。",
        flow: [{ text: "release PR を作る。release PR は自動で作る。", evidence: ["E1"] }],
      },
    ],
  });
  expect(cli("validate", setup(m).file).err).toBe("");
});

const proseModel = (text: string, term = "ファイル", extra: Record<string, unknown> = {}) =>
  model({
    ...STRICT,
    glossary: [{ term, meaning: "用語です。" }],
    features: [{ name: "請求書の申請", purpose: "目的です。", flow: [{ text, evidence: ["E1"] }] }],
    ...extra,
  });
const proseErr = (...a: Parameters<typeof proseModel>) =>
  cli("validate", setup(proseModel(...a)).file);

test("文書規則: 用語の直後の区切り記号（・ -）を表記ゆれと見なさない", () => {
  for (const t of [
    "ファイル・サーバーを選ぶ。",
    "ファイル-サーバーを選ぶ。",
    "ファイル_サーバーを選ぶ。",
  ])
    expect(proseErr(t).err, t).toBe("");
  // 対比: 用語の途中の揺れは検出する。
  expect(proseErr("フ・ァイルを選ぶ。").err).toContain("表記ゆれ");
});

test("文書規則: 長さの検査は操作名と用語集の語を取り除いてから数える", () => {
  const term = "あ".repeat(30);
  expect(proseErr(`${term}${"い".repeat(60)}。`, term).code).toBe(0);
  rejects(
    proseModel(`${term}${"い".repeat(61)}。`, term),
    "model.features[0].flow[0]: 1 文が 61 字です",
  );
});

test("文書規則: 入れ子の括弧は対応を取って丸ごと除外する", () => {
  expect(proseErr("設定（外（内。）の続き。など）を見る。").err).toBe("");
  // 対比: 括弧の外の曖昧語は検出する。
  rejects(proseModel("設定（外（内）の続き）など"), "曖昧語「など」があります");
});

test("文書規則: 表記ゆれは英単語の途中に一致させず、大文字小文字の違いは検出する", () => {
  expect(proseErr("paid と identity を確認する。", "ID").err).toBe("");
  const r = proseErr("id を確認する。", "ID");
  expect(r.code).toBe(1);
  expect(r.err).toContain("表記ゆれ「id」は「ID」");
});

test("文書規則: scope の investigated / notInvestigated も検査する", () => {
  const long = "あ".repeat(61);
  for (const key of ["investigated", "notInvestigated"]) {
    const m = model({
      ...STRICT,
      scope: { investigated: ["請求書"], notInvestigated: ["取消"], [key]: [long] },
    });
    const r = cli("validate", setup(m).file);
    expect(r.code, key).toBe(1);
    expect(r.err, key).toContain(`model.scope.${key}[0]`);
  }
});

test("図の折返しは英数字の語を途中で割らない", () => {
  const m = model({
    features: [
      {
        name: "請求書の申請",
        purpose: "目的です。",
        flow: [10, 16].map((n) => ({
          text: `${"あ".repeat(n)}Conventional Commits を使う。`,
          evidence: ["E1"],
        })),
      },
    ],
  });
  const { text } = generate(m, "public");
  expect(text).toMatch(/<text[^>]*>Conventional/);
  expect(text.match(/<text[^>]*>[^<]*Conventional/g)).toHaveLength(2);
  expect(text.match(/<text[^>]*>[^<]*Commits/g)).toHaveLength(2);
});

// ---- 食い違いの冒頭通知と断定的な対応の抑止（#233） ----
const featureNames = (m: ReturnType<typeof model>) => m.features.map((f) => f.name);
const withConflictOn = (feature: string) =>
  model({ conflicts: [{ ...model().conflicts[0], feature }] });

test("食い違いが 1 件以上あるとき、冒頭に件数と巻末への誘導が出る（0 件では出ない）", () => {
  for (const audience of ["internal", "public"]) {
    const { text } = generate(model(), audience);
    const head = text.slice(text.indexOf("<header>"), text.indexOf('id="scope"'));
    expect(head).toContain("食い違いが 1 件あります");
    expect(head).toContain('href="#conflicts"');
    const none = generate(model({ conflicts: [] }), audience).text;
    expect(none).not.toContain("食い違いが");
  }
});

test("食い違いのある機能では必要な対応を出さず、ない機能は影響を受けない", () => {
  const m = model();
  const other = {
    ...m.features[0],
    name: "請求書の取消",
    actions: [{ text: "取消理由を入力する。", evidence: ["E1"] }],
  };
  const conflicted = withConflictOn("請求書の申請");
  const input = { ...conflicted, features: [m.features[0], other] };
  expect(featureNames(m)).toContain("請求書の申請");
  for (const audience of ["internal", "public"]) {
    const { r, text } = generate(input, audience);
    expect(r.code).toBe(0);
    expect(text).not.toContain("金額を確認する。");
    expect(text).toContain("取消理由を入力する。");
    expect(text).toContain("必要な対応は確定していません");
  }
});

test("食い違いのある機能の変更点でも、必要な対応を出さない", () => {
  const input = cmp([change("changed", "請求書の申請", ["B1", "E1"])], {
    conflicts: withConflictOn("請求書の申請").conflicts,
  });
  const { r, text } = generate(input, "public");
  expect(r.code).toBe(0);
  expect(text).not.toContain("請求書の申請の確認が必要です。");
});

test("validate は存在しない機能を指す食い違いを拒否する", () => {
  const r = cli("validate", setup(withConflictOn("存在しない機能")).file);
  expect(r.code).toBe(1);
  expect(r.err).toContain("存在しない機能");
});

test("調査範囲は、調べた範囲と調べていない範囲を同じ節にまとめる", () => {
  for (const audience of ["internal", "public"]) {
    const { text } = generate(model(), audience);
    const block = text.slice(text.indexOf('id="scope"'), text.indexOf('id="features"'));
    expect(block).toContain("請求書の申請");
    expect(block).toContain("請求書の取消");
  }
});

// ---- ストーリー図（#237） ----
const story = (patch: Record<string, unknown> = {}) => ({
  who: "経理担当者",
  purpose: "月末までに請求書を提出するため",
  features: ["請求書の申請"],
  evidence: ["E1"],
  ...patch,
});

test("ストーリー図: 機能一覧の前に、図と同じ内容の一覧つきで出る", () => {
  const { r, text } = generate(model({ stories: [story()] }), "internal");
  expect(r.code).toBe(0);
  const at = text.indexOf('id="stories"');
  expect(at).toBeGreaterThan(-1);
  expect(at).toBeLessThan(text.indexOf('id="features"'));
  const sec = text.slice(at, text.indexOf('id="features"'));
  expect(sec).toContain("<svg");
  expect(sec).toContain("ストーリー図");
  expect(sec).toContain("<ul>");
  for (const w of ["経理担当者", "請求書の申請"])
    expect(sec.split(w).length - 1).toBeGreaterThanOrEqual(2); // 図と一覧の両方
});

test("ストーリー図の利用者名は図に説明を入れず、一覧の本文で定義する", () => {
  const { r, text } = generate(
    model({
      stories: [story({ who: "代理人" })],
      glossary: [{ term: "代理人", meaning: "本人に代わって申請する人" }],
    }),
    "public",
  );
  expect(r.code, r.err).toBe(0);
  const stories = section(text, "stories");
  expect(stories).toContain('<li>代理人<span class="def">（本人に代わって申請する人）</span>が、');
  expect(stories.match(/class="def"/g)).toHaveLength(1);
});

test("ストーリー図: stories のないモデルには図も節も出ず、同じ入力から同じ HTML が出る", () => {
  expect(generate(model(), "internal").text).not.toContain("ストーリー図");
  expect(generate(model(), "internal").text).not.toContain('id="stories"');
  const a = generate(model({ stories: [story()] }), "public");
  const b = generate(model({ stories: [story()] }), "public");
  expect(a.r.code).toBe(0);
  expect(b.r.code).toBe(0);
  expect(a.text).toContain("ストーリー図");
  expect(b.text).toContain("ストーリー図");
  expect(a.text).toBe(b.text);
});

test("ストーリー図: 機能名の重複を validate が拒否する", () => {
  const f = model().features[0];
  const s = setup(model({ features: [f, { ...f }] }));
  const r = cli("validate", s.file);
  expect(r.code).toBe(1);
  expect(r.err).toContain("重複");
});

test("ストーリー図: 利用者名の空白差を揃え、同じ機能を使う別の目的は残す", () => {
  const stories = [
    story({ who: "経理 担当" }),
    story({ who: "　経理\t 担当 ", purpose: "提出内容を確認するため" }),
  ];
  const { r, text } = generate(model({ stories }), "public");
  expect(r.code, r.err).toBe(0);
  const sec = section(text, "stories");
  expect(sec.match(/<g class="node"/g)).toHaveLength(2);
  expect(sec.match(/<polyline class="edge"/g)).toHaveLength(2);
  for (const s of stories) expect(sec).toContain(`経理 担当が、${s.purpose}、`);
});

test("ストーリー図: 同じストーリー内の機能参照の重複を空白差も含めて拒否する", () => {
  const check = (features: string[]) =>
    cli("validate", setup(model({ stories: [story({ features })] })).file);
  expect(check(["請求書の申請"]).code).toBe(0);
  for (const name of [" 請求書の申請\t", "請求書の申請"]) {
    const r = check(["請求書の申請", name]);
    expect(r.code).toBe(1);
    expect(r.err).toContain("model.stories[0].features[1]");
    expect(r.err).toContain("重複");
  }
});

test("ストーリー図: 存在しない機能・提案中の機能への参照を拒否する", () => {
  for (const name of ["存在しない機能", "自動仕訳"]) {
    const s = setup(model({ stories: [story({ features: [name] })] }));
    const r = cli("validate", s.file);
    expect(r.code).toBe(1);
    expect(r.err).toContain("model.stories[0].features[0]");
  }
});

test("ストーリー図: 規模超過を拒否し、成果物を残さない", () => {
  const many = Array.from({ length: 21 }, (_, i) => story({ who: `利用者${i}` }));
  const g = generate(model({ stories: many }), "internal");
  expect(g.r.code).toBe(1);
  expect(g.r.err).toContain("model.stories");
  expect(existsSync(g.out)).toBe(false);
});

test("ストーリー図: 根拠は 1 件以上で対象版のものだけ。確認済みでない話は図に出ない", () => {
  rejects(
    model({ stories: [story({ evidence: [] })] }),
    "model.stories[0].evidence: 根拠を 1 件以上参照する必要があります",
  );
  const { r, text } = generate(model({ stories: [story({ evidence: ["E3"] })] }), "public");
  expect(r.code).toBe(0);
  expect(text).not.toContain("ストーリー図");
  expect(closing(text)).toContain("経理担当者");
});

test("ストーリー図: public は自由記述の内部情報を拒否し、成果物を残さない", () => {
  const g = generate(
    model({ stories: [story({ purpose: "src/invoice/submit.ts を直すため" })] }),
    "public",
  );
  expect(g.r.code).toBe(1);
  expect(g.r.err).toContain("stories");
  expect(existsSync(g.out)).toBe(false);
});

// ---- 状態遷移図（states） ----
const statesOf = (patch: Record<string, unknown> = {}) => ({
  initial: "下書き",
  names: ["下書き", "申請中", "承認済み"],
  transitions: [
    { from: "下書き", to: "申請中", operation: "申請する", evidence: ["E1"] },
    { from: "申請中", to: "下書き", operation: "差し戻す", evidence: ["E1"] },
    { from: "申請中", to: "下書き", operation: "取り下げる", evidence: ["E2"] },
    { from: "申請中", to: "申請中", operation: "再通知する", evidence: ["E1"] },
    { from: "申請中", to: "承認済み", operation: "承認する", evidence: ["E1"] },
  ],
  ...patch,
});
const withStates = (states: unknown) => {
  const m = model();
  (m.features[0] as Record<string, unknown>).states = states;
  return m;
};
const stateFigure = (text: string) => {
  const i = text.indexOf("状態遷移図");
  return i < 0 ? "" : text.slice(i, text.indexOf("</figure>", i));
};

test("states: 操作のラベル付きの状態遷移図と遷移表が出て、同じ状態間の複数遷移と自己ループも欠けない", () => {
  const { r, text } = generate(withStates(statesOf()), "internal");
  expect(r.code).toBe(0);
  const fig = stateFigure(text);
  for (const op of ["申請する", "差し戻す", "取り下げる", "再通知する", "承認する"])
    expect((fig.match(new RegExp(op, "g")) ?? []).length).toBeGreaterThanOrEqual(2); // 図と表
  expect(fig.match(/<polyline class="edge"/g)?.length).toBe(5);
  expect(fig).toContain("<table");
  expect(fig).toContain('class="initial"');
});

test("states: 状態名の空白差を宣言・初期状態・遷移の両端で揃え、重複を拒否する", () => {
  const states = statesOf({
    names: [" 下書き", "申請  中 "],
    initial: "下書き\t",
    transitions: [{ from: "　下書き", to: "申請\n中", operation: "申請する", evidence: ["E1"] }],
  });
  const { r, text } = generate(withStates(states), "public");
  expect(r.code, r.err).toBe(0);
  expect(stateFigure(text)).toContain("<td>下書き</td><td>申請する</td><td>申請 中</td>");
  const dup = { ...states, names: [...states.names, "申請 中"] };
  const bad = cli("validate", setup(withStates(dup)).file);
  expect(bad.code).toBe(1);
  expect(bad.err).toContain("状態名「申請 中」が重複");
});

test("states: 初期状態は色だけに頼らず、枠の形でも区別される", () => {
  const { text } = generate(withStates(statesOf()), "internal");
  expect(stateFigure(text).match(/class="initial"/g)?.length).toBe(1);
});

test("states のない機能には状態遷移図が出ない", () => {
  const { text } = generate(model(), "internal");
  expect(text).not.toContain("状態遷移図");
});

test("states: 同じ入力から同じ HTML が出る", () => {
  const a = generate(withStates(statesOf()), "internal").text;
  const b = generate(withStates(statesOf()), "internal").text;
  expect(a).toBe(b);
});

test("states: public は根拠を出さず、internal は根拠を折りたたみで残す", () => {
  const pub = generate(withStates(statesOf()), "public").text;
  expect(pub).not.toContain("submit.ts");
  expect(stateFigure(pub)).toContain("申請する");
  const int = generate(withStates(statesOf()), "internal").text;
  expect(stateFigure(int)).toContain("根拠を表示");
});

test("states: 推測と未確認の遷移は図と表に出ず、巻末へ回る", () => {
  const s = statesOf({
    transitions: [
      { from: "下書き", to: "申請中", operation: "申請する", evidence: ["E1"] },
      {
        from: "申請中",
        to: "承認済み",
        operation: "自動承認する",
        evidence: ["E3"],
      },
    ],
  });
  const { text } = generate(withStates(s), "public");
  expect(stateFigure(text)).not.toContain("自動承認する");
  expect(text).toContain("自動承認する");
});

test("states: public で遷移の自由記述や状態名に内部情報があれば拒否し、成果物を残さない", () => {
  const transition = (from: string, operation: string) =>
    statesOf({
      initial: from,
      names: [from, "申請中"],
      transitions: [{ from, to: "申請中", operation, evidence: ["E1"] }],
    });
  expect(generate(withStates(transition("下書き", "申請する")), "public").r.code).toBe(0);
  for (const [s, reason] of [
    [
      transition("下書き", "src/invoice/submit.ts"),
      "出力.current[0].states.transitions[0].operation: 登録済みの内部情報を含みます（根拠 E1 の path）",
    ],
    [
      transition(`x ${COMMIT}`, "申請する"),
      "出力.current[0].states.initial: 登録済みの内部情報を含みます（target.commit）",
    ],
  ] as const) {
    const { r, html } = generate(withStates(s), "public");
    expect(r.code).toBe(1);
    expect(r.err).toContain(reason);
    expect(r.err).not.toContain("未定義の状態");
    expect(existsSync(html)).toBe(false);
  }
});

test("states: validate は不正な構造を拒否する", () => {
  const bad: [string, unknown][] = [
    ["重複", statesOf({ names: ["下書き", "下書き", "申請中", "承認済み"] })],
    [
      "未定義",
      statesOf({
        transitions: [
          {
            from: "下書き",
            to: "存在しない",
            operation: "申請する",
            evidence: ["E1"],
          },
        ],
      }),
    ],
    ["初期状態", statesOf({ initial: "存在しない" })],
    ["initial", (({ initial: _i, ...rest }) => rest)(statesOf())],
    ["遷移", statesOf({ transitions: [] })],
    [
      "規模",
      statesOf({
        names: Array.from({ length: 31 }, (_, i) => `状態${i}`),
        initial: "状態0",
      }),
    ],
    [
      "規模",
      statesOf({
        transitions: Array.from({ length: 61 }, () => ({
          from: "下書き",
          to: "申請中",
          operation: "申請する",
          evidence: ["E1"],
        })),
      }),
    ],
  ];
  for (const [reason, s] of bad) {
    const r = cli("validate", setup(withStates(s)).file);
    expect(r.code).toBe(1);
    expect(r.err).toContain(reason);
    const g = generate(withStates(s), "internal");
    expect(g.r.code).toBe(1);
    expect(existsSync(g.out)).toBe(false);
  }
});

test("states: 比較元の根拠は対象版の遷移に使えない", () => {
  const input = cmp([change("added", "請求書の申請", ["E1"])]);
  (input.features[0] as Record<string, unknown>).states = statesOf({
    transitions: [{ from: "下書き", to: "申請中", operation: "申請する", evidence: ["B1"] }],
  });
  const r = cli("validate", setup(input).file);
  expect(r.code).toBe(1);
  expect(r.err).toContain("比較元");
});

// ---- 判断図（#235） ----
const dnode = (id: string, text: string, ev: string, options: [string, string][]) => ({
  id,
  question: { text, evidence: [ev] },
  options: options.map(([label, next]) => ({ label, next })),
});
const dresult = (id: string, text: string, ev = "E1") => ({
  id,
  result: { text, evidence: [ev] },
});
const decisionTree = () => ({
  start: "q1",
  nodes: [
    dnode("q1", "締め日前ですか。", "E1", [
      ["はい", "r1"],
      ["いいえ", "q2"],
    ]),
    dresult("r1", "そのまま申請する。"),
    dnode("q2", "上長の承認はありますか。", "E2", [
      ["あります", "r2"],
      ["ありません", "r3"],
    ]),
    dresult("r2", "翌月分として申請する。"),
    dresult("r3", "上長へ承認を依頼する。", "E2"),
  ],
});
const withDecision = (d: unknown, patch: Record<string, unknown> = {}) => {
  // 既定は食い違いなし（feature のない食い違いはガイド全体の対応を保留にするため）。
  const m = model({ conflicts: [], ...patch });
  return { ...m, features: [{ ...m.features[0], decision: d }, m.features[1]] };
};
const rejectsDecision = (d: unknown, message: string) => {
  const s = setup(withDecision(d));
  const v = cli("validate", s.file);
  expect(v.code).toBe(1);
  expect(v.err).toContain(message);
  const g = cli("generate", s.file, "--audience", "internal", "--out", s.out);
  expect(g.code).toBe(1);
  expect(existsSync(s.out)).toBe(false);
};

test("判断図は、図と入れ子の一覧で出る（同じ入力から同じ HTML）", () => {
  for (const audience of ["internal", "public"]) {
    const g = generate(withDecision(decisionTree()), audience);
    expect(g.r.code).toBe(0);
    expect(g.text).toContain("請求書の申請の判断図");
    expect(g.text).toContain("質問: 締め日前ですか。");
    expect(g.text).toContain("対応: 上長へ承認を依頼する。");
    expect(g.text).toContain(">いいえ<");
    expect(g.text).toContain("「いいえ」の場合");
    expect(generate(withDecision(decisionTree()), audience).text).toBe(g.text);
  }
});

test("判断図のない機能と、decision のない既存のモデルには図が出ない", () => {
  const g = generate(model(), "internal");
  expect(g.r.code).toBe(0);
  expect(g.text).not.toContain("判断図");
});

test("validate は不正な判断図を拒否し、成果物を残さない", () => {
  const t = () => decisionTree();
  expect(cli("validate", setup(withDecision(t())).file).code).toBe(0);
  const cyc = t();
  cyc.nodes[3] = dnode("r2", "戻る。", "E1", [["戻る", "q1"]]) as never;
  rejectsDecision(cyc, "循環");
  const orphan = t();
  orphan.nodes.push(dresult("r9", "どこからも来ない。"));
  rejectsDecision(orphan, "到達できません");
  const dangling = t();
  dangling.nodes[1] = dnode("r1", "次へ。", "E1", [["進む", "zz"]]) as never;
  rejectsDecision(dangling, "存在しないノード");
  const open = t();
  open.nodes[1] = dnode("r1", "行き止まり。", "E1", []) as never;
  rejectsDecision(open, "選択肢がありません");
  const dup = t();
  dup.nodes[2] = dresult("r1", "重複。") as never;
  rejectsDecision(dup, "重複");
  const shared = t();
  shared.nodes[2] = dnode("q2", "共有。", "E1", [["a", "r1"]]) as never;
  rejectsDecision(shared, "複数の選択肢");
  const noStart = { ...t(), start: "none" };
  rejectsDecision(noStart, "始点");
  const both = t();
  (both.nodes[1] as Record<string, unknown>).question = {
    text: "両方。",
    evidence: ["E1"],
  };
  rejectsDecision(both, "どちらか一方");
});

test("判断図は同じ質問の選択肢の重複を空白差も含めて拒否する", () => {
  const tree = (first: string, second: string) => ({
    start: "q1",
    nodes: [
      dnode("q1", "締め日前ですか。", "E1", [
        [first, "r1"],
        [second, "q2"],
      ]),
      ...decisionTree().nodes.slice(1),
    ],
  });
  rejectsDecision(tree("はい", "はい"), "同じ質問で選択肢が重複しています");
  rejectsDecision(tree("申請 する", "　申請\t する "), "同じ質問で選択肢が重複しています");
  accepts(withDecision(tree("あります", "ありません")));
});

test("validate は判断図の規模の超過を拒否する（上限ちょうどは通る）", () => {
  const chain = (n: number) => ({
    start: "q0",
    nodes: [
      ...Array.from({ length: n }, (_, i) =>
        dnode(`q${i}`, "続けますか。", "E1", [
          ["はい", i + 1 < n ? `q${i + 1}` : "end"],
          ["いいえ", `x${i}`],
        ]),
      ),
      ...Array.from({ length: n }, (_, i) => dresult(`x${i}`, "終える。")),
      dresult("end", "完了する。"),
    ],
  });
  expect(cli("validate", setup(withDecision(chain(6))).file).code).toBe(0);
  rejectsDecision(chain(7), "深さ");
  const wide = {
    start: "q0",
    nodes: [
      dnode(
        "q0",
        "選びますか。",
        "E1",
        Array.from({ length: 6 }, (_, i): [string, string] => [`選択${i}`, `x${i}`]),
      ),
      ...Array.from({ length: 6 }, (_, i) => dresult(`x${i}`, "終える。")),
    ],
  };
  rejectsDecision(wide, "選択肢");
  const big = {
    start: "q0",
    nodes: [
      dnode(
        "q0",
        "選びますか。",
        "E1",
        Array.from({ length: 5 }, (_, i): [string, string] => [`選択${i}`, `x${i}`]),
      ),
      ...Array.from({ length: 21 }, (_, i) => dresult(`x${i}`, "終える。")),
    ],
  };
  rejectsDecision(big, "ノード");
});

test("判断図の主張は対象版の根拠を引く", () => {
  const d = decisionTree();
  d.nodes[1] = dresult("r1", "比較元。", "B1") as never;
  const s = setup(
    withDecision(d, {
      baseline: { commit: "f".repeat(40), confirmedOn: "2026-10-01" },
      evidence: [
        ...evidence,
        {
          id: "B1",
          kind: "code-verified",
          version: "baseline",
          commit: "f".repeat(40),
          path: "a",
        },
      ],
      changes: [
        {
          feature: "請求書の申請",
          status: "unchanged",
          who: "経理担当者",
          summary: "変更なし。",
          action: "不要です。",
          evidence: ["E1"],
        },
      ],
    }),
  );
  const r = cli("validate", s.file);
  expect(r.code).toBe(1);
  expect(r.err).toContain("比較元のものです");
});

test("食い違いのある機能の判断図は、結果で断定的な対応を示さない", () => {
  const input = withDecision(decisionTree(), {
    conflicts: [{ ...model().conflicts[0], feature: "請求書の申請" }],
  });
  for (const audience of ["internal", "public"]) {
    const { r, text } = generate(input, audience);
    expect(r.code).toBe(0);
    expect(text).toContain("質問: 締め日前ですか。");
    expect(text).not.toContain("上長へ承認を依頼する。");
    expect(text).toContain("対応: 必要な対応は確定していません");
  }
});

test("保留中の判断図は未確認の質問を巻末に残し、未確認の結果を伏せる", () => {
  const m = documentModel();
  const decision = {
    start: "q",
    nodes: [
      dnode("q", "事前確認が必要ですか。", "E3", [["はい", "r"]]),
      dresult("r", "上長へ承認を依頼します。", "E3"),
    ],
  };
  const input = {
    ...m,
    features: [{ ...m.features[0], decision, decisionCaption: "上長へ承認を依頼します。" }],
    examples: [],
  };
  for (const g of [generate(input, "public"), generate(input, "internal"), generateDoc(input)]) {
    expect(g.r.code, g.r.err).toBe(0);
    const tail = section(g.text, "unconfirmed");
    expect(tail).toContain("事前確認が必要ですか。");
    expect(tail).toContain("請求書の申請: 判断結果（保留中・未確認）");
    expect(g.text).not.toContain("上長へ承認を依頼します。");
    expect(g.text).not.toContain("判断図");
  }
  const resolved = generateDoc({ ...input, conflicts: [] });
  expect(resolved.r.code, resolved.r.err).toBe(0);
  expect(section(resolved.text, "unconfirmed")).toContain("上長へ承認を依頼します。");
});

test("確認できていない主張を含む判断図は、図に出ず巻末へ回る", () => {
  const d = decisionTree();
  d.nodes[1] = dresult("r1", "推測の対応です。", "E3") as never;
  const { r, text } = generate(withDecision(d), "internal");
  expect(r.code).toBe(0);
  expect(text).not.toContain("判断図");
  const tail = text.slice(text.indexOf('id="unconfirmed"'));
  expect(tail).toContain("推測の対応です。");
});

test("public: 判断図の自由記述の内部情報を拒否し、短い識別子とは衝突しない", () => {
  const d = decisionTree();
  d.nodes[1] = dresult("r1", "src/invoice/submit.ts を開く。") as never;
  const bad = generate(withDecision(d), "public");
  expect(bad.r.code).toBe(1);
  expect(bad.r.err).toContain("出力.");
  expect(existsSync(bad.out)).toBe(false);
  const lbl = decisionTree();
  lbl.nodes[0] = dnode("q1", "締め日前ですか。", "E1", [
    ["はい", "r1"],
    ["issue 56 の場合", "q2"],
  ]) as never;
  const badLabel = generate(withDecision(lbl), "public");
  expect(badLabel.r.code).toBe(1);
  expect(badLabel.r.err).toContain("出力.current[0].decision[0].options[1].label: 内部情報の形式");
  const collide = generate(
    withDecision(decisionTree(), {
      evidence: [{ ...evidence[0], symbol: "q1" }, ...evidence.slice(1)],
    }),
    "public",
  );
  expect(collide.r.code).toBe(0);
});

test("判断図の文章にも文書規則が効く（版の指定でエラー）", () => {
  const d = decisionTree();
  d.nodes[1] = dresult("r1", "適宜申請する。") as never;
  const strict = setup(withDecision(d, STRICT));
  const r = cli("validate", strict.file);
  expect(r.code).toBe(1);
  expect(r.err).toContain("曖昧語");
  const loose = cli("validate", setup(withDecision(d)).file);
  expect(loose.code).toBe(0);
  expect(loose.err).toContain("警告");
});

// ---- レビュー指摘への対応 ----
const flowModel = (steps: [string, string][]) =>
  model({
    features: [
      {
        name: "請求書の申請",
        purpose: "請求書を提出する。",
        flow: steps.map(([text, ev]) => ({ text, evidence: [ev] })),
      },
    ],
  });
const featureOf = (text: string) =>
  text.slice(text.indexOf('id="feature-1"'), text.indexOf('id="unconfirmed"'));

test("未確認の手順が確認済みの手順の間にあるとき、欠落の印を出し、流れ図は出さない", () => {
  for (const audience of ["internal", "public"]) {
    const { r, text } = generate(
      flowModel([
        ["入力する。", "E1"],
        ["保存する。", "E3"],
        ["結果を開く。", "E1"],
      ]),
      audience,
    );
    expect(r.code).toBe(0);
    const f = featureOf(text);
    expect(f).toMatch(/入力する。.*確認できていない手順.*<ol start="2">.*結果を開く。/s);
    expect(f).not.toContain("<svg");
    expect(f).toContain("流れ図");
    expect(f).toContain("流れ図は出しません");
    expect(f).not.toContain("保存する。");
    expect(closing(text)).toContain("保存する。");
  }
});

test("未確認の手順が先頭・末尾だけにあるとき、印だけ足して流れ図は出す", () => {
  for (const steps of [
    [
      ["保存する。", "E3"],
      ["結果を開く。", "E1"],
    ],
    [
      ["入力する。", "E1"],
      ["保存する。", "E3"],
    ],
  ] as [string, string][][]) {
    const { text } = generate(flowModel(steps), "internal");
    const f = featureOf(text);
    expect(f).toContain("確認できていない手順");
    expect(f).toContain("<svg");
    expect(f).not.toContain("流れ図は出しません");
  }
  const full = featureOf(generate(flowModel([["入力する。", "E1"]]), "internal").text);
  expect(full).not.toContain("確認できていない手順");
});

const genCmp = (m: unknown, audience: string) => {
  const s = setup(m);
  const r = cli("generate", s.file, "--audience", audience, "--out", s.out);
  const html = join(s.out, `${COMMIT}-vs-${BASE}-${audience}`, "index.html");
  return { r, text: existsSync(html) ? readFileSync(html, "utf8") : "" };
};

test("conflicts.feature は changes にだけある機能も指せ、保留になる。どちらにもなければ拒否する", () => {
  const input = cmp([change("added", "一括申請", ["E1"])], {
    conflicts: [{ ...model().conflicts[0], feature: "一括申請" }],
  });
  expect(cli("validate", setup(input).file).code).toBe(0);
  const { r, text } = genCmp(input, "public");
  expect(r.code).toBe(0);
  expect(text).not.toContain("一括申請の確認が必要です。");
  rejects(
    { ...input, conflicts: [{ ...model().conflicts[0], feature: "どこにもない" }] },
    "機能「どこにもない」は model.features にも model.changes にもありません",
  );
});

test("巻末へ回した変更点は action を、ストーリーは対象機能を残し、保留は断定しない", () => {
  const m = cmp(
    [
      { ...change("changed", "請求書の申請", ["E3", "B1"]), action: "金額を再入力する。" },
      { ...change("added", "一括申請", ["E3"]), action: "一括で出す。" },
    ],
    {
      conflicts: [{ ...model().conflicts[0], feature: "一括申請" }],
      stories: [story({ evidence: ["E3"] })],
    },
  );
  for (const audience of ["internal", "public"]) {
    const g = genCmp(m, audience);
    expect(g.r.code).toBe(0);
    const rest = closing(g.text);
    expect(rest).toContain("金額を再入力する。");
    expect(rest).not.toContain("一括で出す。");
    expect(rest).toContain("必要な対応は確定していません");
    expect(rest).toContain("月末までに請求書を提出するため");
    expect(rest).toContain("請求書の申請");
  }
});

test("changed は対象版と比較元の両方に確認済みの根拠があるときだけ本文に残る", () => {
  const m = cmp([
    { ...change("changed", "請求書の申請", ["E3", "B1"]), summary: "片側だけの変更です。" },
  ]);
  const { text } = genCmp(m, "public");
  expect(bodyOf(text)).not.toContain("片側だけの変更です。");
  expect(closing(text)).toContain("片側だけの変更です。");
});

test("ストーリー図: internal の一覧は根拠を折りたたみで出し、public は出さない", () => {
  const m = model({
    evidence: [
      ...evidence,
      { id: "E9", kind: "code-verified", commit: COMMIT, path: "src/story-only.ts" },
    ],
    stories: [story({ evidence: ["E9"] })],
  });
  const int = generate(m, "internal").text;
  const sec = int.slice(int.indexOf('id="stories"'), int.indexOf('id="features"'));
  expect(sec).toContain("src/story-only.ts");
  expect(sec).toContain("根拠を表示");
  const pub = generate(m, "public").text;
  expect(pub).not.toContain("story-only");
  expect(pub).not.toContain("根拠を表示");
});

const featureList = (n: number, prefix = "機能") =>
  Array.from({ length: n }, (_, i) => ({
    name: `${prefix}${i}`,
    purpose: "目的です。",
    flow: [{ text: "押す。", evidence: ["E1"] }],
  }));
test("ストーリー図: 利用者と機能を別々に数える（合計 30 は通り、同名でも 31 は拒否する）", () => {
  const n = (k: number) => featureList(k).map((f) => f.name);
  const users = Array.from({ length: 15 }, (_, i) => `利用者${i}`);
  const each = (who: string[], feats: string[]) =>
    who.map((w, i) => story({ who: w, features: i === 0 ? feats.slice(0, 1) : [feats[i]] }));
  const ok = model({ features: featureList(15), stories: each(users, n(15)) });
  expect(cli("validate", setup(ok).file).code).toBe(0);
  // 利用者 15 + 機能 16 = 31。利用者名「機能0」が機能名と一致しても別ノードとして数える。
  const named = ["機能0", ...users.slice(1)];
  const bad = each(named, n(16));
  bad[0] = story({ who: "機能0", features: [n(16)[0], n(16)[15]] });
  const r = cli("validate", setup(model({ features: featureList(16), stories: bad })).file);
  expect(r.code).toBe(1);
  expect(r.err).toContain("31");
});

test("構造エラーがあっても、文書規則の警告は表示される（終了コードは 1）", () => {
  const m = model({ summary: "あ".repeat(61) + "。" });
  (m.features[0].flow[0] as { evidence: string[] }).evidence = ["E404"];
  const r = cli("validate", setup(m).file);
  expect(r.code).toBe(1);
  expect(r.err).toContain("E404");
  expect(r.err).toContain("警告 model.summary");
});

test("文書規則: 対応しない括弧は除外せず、対応する括弧だけを除外する", () => {
  const bad = proseErr("「適宜』を選ぶ。");
  expect(bad.code).toBe(1);
  expect(bad.err).toContain("曖昧語「適宜」");
  expect(proseErr("「適宜」を選ぶ。").err).toBe("");
});

test("文書規則: 濁点付きの半角カナも表記ゆれとして、原文の半角表記で報告する", () => {
  const r = proseErr("全角ＡＢＣのあとにｶﾞｲﾄﾞを開く。", "ガイド");
  expect(r.code).toBe(1);
  expect(r.err).toContain("表記ゆれ「ｶﾞｲﾄﾞ」は「ガイド」に統一します");
  expect(proseErr("ガイドを開く。", "ガイド").err).toBe("");
});

test("判断図: 結果だけの図の説明に「undefined」を出さない", () => {
  const d = { start: "r1", nodes: [dresult("r1", "そのまま申請する。")] };
  const { r, text } = generate(withDecision(d), "internal");
  expect(r.code).toBe(0);
  expect(text).not.toContain("undefined");
  expect(text).toContain("対応を示す図");
});

// ---- 最終の HTML の走査 ----
{
  const LEAK = "src/invoice/submit.ts";
  const decisionWith = (f: (d: ReturnType<typeof decisionTree>) => void) => {
    const d = decisionTree();
    f(d);
    return withDecision(d);
  };
  const cases: [string, unknown][] = [
    [
      "decision 質問",
      decisionWith((d) => {
        d.nodes[0] = dnode("q1", `${LEAK} を見ますか。`, "E1", [
          ["はい", "r1"],
          ["いいえ", "q2"],
        ]) as never;
      }),
    ],
    [
      "decision 選択肢",
      decisionWith((d) => {
        d.nodes[0] = dnode("q1", "締め日前ですか。", "E1", [
          [LEAK, "r1"],
          ["いいえ", "q2"],
        ]) as never;
      }),
    ],
    [
      "states 状態名",
      withStates(
        statesOf({
          initial: LEAK,
          names: [LEAK, "申請中"],
          transitions: [{ from: LEAK, to: "申請中", operation: "申請する", evidence: ["E1"] }],
        }),
      ),
    ],
    [
      "states 操作",
      withStates(
        statesOf({
          transitions: [{ from: "下書き", to: "申請中", operation: LEAK, evidence: ["E1"] }],
        }),
      ),
    ],
    ["stories who", model({ stories: [story({ who: LEAK })] })],
    ["stories purpose", model({ stories: [story({ purpose: LEAK })] })],
    ["glossary 意味", model({ glossary: [{ term: "締め日", meaning: LEAK }] })],
    ["glossary 用語", model({ glossary: [{ term: LEAK, meaning: "意味です。" }] })],
    [
      "conflicts",
      model({
        conflicts: [{ ...model().conflicts[0], summary: `${LEAK} の扱いが異なります。` }],
      }),
    ],
    [
      "conflicts 値",
      model({
        conflicts: [
          { ...model().conflicts[0], code: { text: `${COMMIT} の上限です。`, evidence: ["E1"] } },
        ],
      }),
    ],
  ];
  for (const [name, m] of cases)
    test(`public: ${name} への内部情報の混入を拒否し、成果物を残さない`, () => {
      const g = generate(m, "public");
      expect(g.r.code).toBe(1);
      expect(g.r.err).toMatch(/登録済みの内部情報|内部情報の形式/);
      expect(existsSync(g.out)).toBe(false);
    });
}

test("public: 投影後に加わる固定の文言（見出し）に登録済みの値が現れても、最終の HTML の走査で拒否する", () => {
  const g = generate(
    model({ evidence: [{ ...evidence[0], symbol: "目次" }, evidence[1], evidence[2]] }),
    "public",
  );
  expect(g.r.code).toBe(1);
  expect(g.r.err).toContain("HTML: 登録済みの内部情報を含みます（根拠 E1 の symbol）");
  expect(existsSync(g.out)).toBe(false);
});

test("conflicts[].feature: 版つきの文書規則ではエラー、版なしでは警告のままで生成でき、ガイド全体の対応が保留になる", () => {
  const bare = model().conflicts.map(({ feature: _, ...c }: Record<string, unknown>) => c);
  const strict = cli("validate", setup(model({ writingRules: "1", conflicts: bare })).file);
  expect(strict.code).toBe(1);
  expect(strict.err).toContain("model.conflicts[0].feature");
  expect(strict.err).not.toContain("警告");
  const named = cli("validate", setup(model({ ...STRICT })).file);
  expect(named.code).toBe(0);
  const loose = setup(model({ conflicts: bare }));
  const v = cli("validate", loose.file);
  expect(v.code).toBe(0);
  expect(v.err).toContain("警告 model.conflicts[0].feature");
  expect(v.err).toContain("ガイド全体の必要な対応を保留");
  const g = generate(model({ conflicts: bare }), "public");
  expect(g.r.code).toBe(0);
  expect(g.text).not.toContain("金額を確認する。");
  expect(g.text).toContain("必要な対応は確定していません");
  expect(g.text).toContain('id="conflict-notice"');
});

test("feature のない食い違いが 1 件でもあれば、全機能の対応・変更点・判断図の結果を保留にする", () => {
  const named = { ...model().conflicts[0], feature: "請求書の申請" };
  const bare = { ...model().conflicts[0], feature: undefined };
  const base = withDecision(decisionTree(), { conflicts: [named, bare] });
  const other = {
    ...base.features[0],
    name: "請求書の取消",
    actions: [{ text: "取消理由を入力する。", evidence: ["E1"] }],
  };
  const input = { ...base, features: [base.features[0], other] };
  for (const audience of ["internal", "public"]) {
    const { r, text } = generate(input, audience);
    expect(r.code).toBe(0);
    expect(text).not.toContain("取消理由を入力する。");
    expect(text).not.toContain("金額を確認する。");
    expect(text).not.toContain("上長へ承認を依頼する。");
    expect(text).toContain("対応: 必要な対応は確定していません");
  }
  const changed = cmp(
    [{ ...change("changed", "請求書の取消", ["B1", "E1"]), action: "再申請する。" }],
    {
      conflicts: [bare],
    },
  );
  const g = genCmp(changed, "public");
  expect(g.r.code).toBe(0);
  expect(g.text).not.toContain("再申請する。");
});

// ---- レビュー対応: 操作名の先頭区切り、対象外の食い違い、全体保留時の巻末（#239） ----
test("文書規則: 先頭に区切りを持つ操作名の完全一致を表記ゆれと見なさない", () => {
  for (const op of ["--help", "_id"]) {
    const m = model({
      ...STRICT,
      features: [
        {
          name: "請求書の申請",
          purpose: "目的です。",
          operations: [op],
          flow: [{ text: `${op} を指定する。`, evidence: ["E1"] }],
        },
      ],
    });
    const r = cli("validate", setup(m).file);
    expect(r.err, op).toBe("");
    expect(r.code, op).toBe(0);
  }
});

const outOfScope = { ...model().conflicts[0], feature: undefined, scope: "out-of-scope" };

test("対象外の食い違い: 比較元のない機能 A のモデルでも scope で記録でき、A の対応は保留にならない", () => {
  const m = model({ ...STRICT, conflicts: [outOfScope] });
  for (const audience of ["internal", "public"]) {
    const { r, text } = generate(m, audience);
    expect(r.code, r.err).toBe(0);
    expect(text).toContain("金額を確認する。");
    expect(text).toContain("食い違いが 1 件あります");
    expect(text).toContain('id="conflicts"');
    expect(text).toContain("上限は 100 万円です。");
  }
  // 機能名つきの食い違いは、その機能だけを保留にする（対象外と併記しても他は保留にならない）。
  const mixed = generate(
    model({ ...STRICT, conflicts: [STRICT.conflicts[0], outOfScope] }),
    "public",
  );
  expect(mixed.text).toContain("食い違いが 2 件あります");
});

test("対象外の食い違い: feature も scope もないものは全体保留のまま、両方あるか不正な scope はエラー", () => {
  const bare = { ...model().conflicts[0], feature: undefined };
  const held = generate(model({ conflicts: [outOfScope, bare] }), "public");
  expect(held.r.code).toBe(0);
  expect(held.text).not.toContain("金額を確認する。");
  const strict = cli("validate", setup(model({ writingRules: "1", conflicts: [bare] })).file);
  expect(strict.code).toBe(1);
  expect(strict.err).toContain("out-of-scope");
  const both = cli(
    "validate",
    setup(model({ writingRules: "1", conflicts: [{ ...outOfScope, feature: "請求書の申請" }] }))
      .file,
  );
  expect(both.code).toBe(1);
  expect(both.err).toContain("model.conflicts[0].scope");
  for (const scope of ["other", ""]) {
    const r = cli("validate", setup(model({ conflicts: [{ ...outOfScope, scope }] })).file);
    expect(r.code, scope).toBe(1);
    expect(r.err, scope).toContain("model.conflicts[0].scope");
  }
});

test("全体保留でも、未確認の対応は保留中として巻末に残り、確認済みの対応は本文で保留のまま", () => {
  const bare = { ...model().conflicts[0], feature: undefined };
  const f = model().features[0];
  const input = model({
    conflicts: [bare],
    features: [
      {
        ...f,
        actions: [
          { text: "未確認の操作を実行する。", evidence: ["E3"] },
          { text: "金額を確認する。", evidence: ["E1"] },
        ],
      },
    ],
  });
  for (const audience of ["internal", "public"]) {
    const { r, text } = generate(input, audience);
    expect(r.code, r.err).toBe(0);
    const tail = text.slice(text.indexOf('id="unconfirmed"'));
    expect(tail).toContain("請求書の申請");
    expect(tail).toContain("請求書の申請: 必要な対応（保留中・未確認）");
    expect(text).not.toContain("未確認の操作を実行する。");
    expect(text).not.toContain("金額を確認する。");
    expect(text).toContain("必要な対応は確定していません");
  }
});

// ---- 見た目の規則（文書規則の版 2） ----
const VISUAL = {
  ...STRICT,
  writingRules: "2",
  overview: ["請求書の申請の手順がわかります。", "提案中の機能がわかります。"],
};
const FLOW_CAPTIONS = [
  { flowCaption: "この図は、申請から通知までの順序を示します。" },
  { flowCaption: "この図は、提案中の自動仕訳の順序を示します。" },
];
function visualModel(patch: Record<string, unknown> = {}) {
  const m = model(VISUAL);
  return {
    ...m,
    features: m.features.map((f, i) => ({ ...f, ...FLOW_CAPTIONS[i] })),
    ...patch,
  };
}
const withFeatures = (
  fn: (f: ReturnType<typeof model>["features"][number], i: number) => object,
) => {
  const m = visualModel();
  return { ...m, features: m.features.map((f, i) => ({ ...f, ...fn(f, i) })) };
};
const noCaption = () => {
  const m = visualModel();
  return {
    ...m,
    features: m.features.map(({ flowCaption: _c, ...f }: Record<string, unknown>) => f),
  };
};

test("見た目の規則: 版 2 の完全なモデルは通り、生成できる", () => {
  expect(cli("validate", setup(visualModel()).file).code).toBe(0);
  expect(generate(visualModel(), "public").r.code).toBe(0);
});

test("見た目の規則: 図のキャプションがないと、版 2 ではエラー、版 1 以下では何も言わない", () => {
  const strict = cli("validate", setup(noCaption()).file);
  expect(strict.code).toBe(1);
  expect(strict.err).toContain("flowCaption");
  const loose = cli("validate", setup(model()).file);
  expect(loose.code).toBe(0);
  expect(loose.err).not.toContain("flowCaption");
});

test("見た目の規則: キャプションは 1 文で、作成者の文が図に出る", () => {
  const two = withFeatures((_f, i) =>
    i === 0 ? { flowCaption: "この図は流れです。順に進みます。" } : {},
  );
  const r = cli("validate", setup(two).file);
  expect(r.code).toBe(1);
  expect(r.err).toContain("1 文");
  const g = generate(
    withFeatures((f) => ({ flow: f.flow.map((step) => ({ ...step, evidence: ["E1"] })) })),
    "public",
  );
  expect(g.text).toContain("<figcaption>この図は、申請から通知までの順序を示します。</figcaption>");
});

test("見た目の規則: 状態遷移図・判断図・ストーリー図にもキャプションが要る", () => {
  const states = withFeatures((_f, i) =>
    i === 0
      ? {
          states: {
            initial: "下書き",
            names: ["下書き", "申請済み"],
            transitions: [
              { from: "下書き", to: "申請済み", operation: "申請する", evidence: ["E1"] },
            ],
          },
        }
      : {},
  );
  const r = cli("validate", setup(states).file);
  expect(r.code).toBe(1);
  expect(r.err).toContain("statesCaption");
  const decision = withFeatures((_f, i) =>
    i === 0
      ? {
          decision: {
            start: "r1",
            nodes: [{ id: "r1", result: { text: "金額を確認する。", evidence: ["E1"] } }],
          },
        }
      : {},
  );
  expect(cli("validate", setup(decision).file).err).toContain("decisionCaption");
  const stories = visualModel({
    stories: [
      { who: "経理担当者", purpose: "請求書を出す", features: ["請求書の申請"], evidence: ["E1"] },
    ],
  });
  expect(cli("validate", setup(stories).file).err).toContain("storiesCaption");
});

test("見た目の規則: 冒頭の要点は 3 行以内で、「このガイドでわかること」に出る", () => {
  const overview = ["一つ目です。", "二つ目です。", "三つ目です。"];
  accepts(visualModel({ overview }));
  rejects(
    visualModel({ overview: [...overview, "四つ目です。"] }),
    "model.overview: 冒頭の要点は 3 行までです（4 行）",
  );
  const { overview: _o, ...none } = visualModel() as Record<string, unknown>;
  const missing = cli("validate", setup(none).file);
  expect(missing.code).toBe(1);
  expect(missing.err).toContain("overview");
  const g = generate(visualModel(), "public");
  const at = g.text.indexOf("このガイドでわかること");
  expect(at).toBeGreaterThan(0);
  expect(at).toBeLessThan(g.text.indexOf("<nav"));
  expect(g.text).toContain("<li>請求書の申請の手順がわかります。</li>");
  expect(generate(model(), "public").text).not.toContain("このガイドでわかること");
});

test("見た目の規則: 目次は 4 節以上のときだけ出る", () => {
  expect(generate(visualModel(), "public").text).toContain("<nav");
  const onlyProposed = visualModel({ features: [visualModel().features[1]], conflicts: [] });
  const g = generate(onlyProposed, "public");
  expect(g.r.code).toBe(0);
  expect(g.text).not.toContain("<nav");
});

test("見た目の規則: 図のキャプションに現れた用語は、その後の本文の初出でだけ定義する", () => {
  const base = documentModel();
  const input = {
    ...base,
    glossary: [{ term: "返却", meaning: "結果を申請者に返すことです。" }],
    features: [
      {
        ...base.features[0],
        flow: [{ text: "申請を送ります。", evidence: ["E1"] }],
        flowCaption: "結果を返却します。",
      },
      {
        ...base.features[1],
        flow: [
          { text: "返却を記録します。", evidence: ["E1"] },
          { text: "返却を確認します。", evidence: ["E1"] },
        ],
      },
    ],
  };
  for (const result of [
    generate(input, "public"),
    generate(input, "internal"),
    generateDoc(input),
  ]) {
    expect(result.r.code, result.r.err).toBe(0);
    expect(section(result.text, "feature-1")).toContain(
      "<figcaption>結果を返却します。</figcaption>",
    );
    expect(section(result.text, "feature-2")).toContain(
      '返却<span class="def">（結果を申請者に返すことです。）</span>を記録します。',
    );
    expect(result.text.match(/<span class="def">/g)).toHaveLength(1);
    expect(section(result.text, "glossary")).toContain(
      "<dt>返却</dt><dd>結果を申請者に返すことです。</dd>",
    );
  }
});

test("内部版では根拠のパスと注記を保ち、用語の説明は初めて本文に現れた箇所に付ける", () => {
  const path = "src/CSV/export.ts";
  const note = "原本の保存処理";
  const input = model({
    evidence: [{ ...evidence[0], path, note }],
    glossary: [
      { term: "CSV", meaning: "コンマ区切りの形式です。" },
      { term: "原本", meaning: "提出した書類です。" },
    ],
    conflicts: [],
    features: [
      {
        name: "請求書の申請",
        purpose: "請求書を提出します。",
        flow: [
          { text: "申請します。", evidence: ["E1"] },
          { text: "CSVと原本を保存します。", evidence: ["E1"] },
        ],
      },
    ],
  });
  for (const audience of ["internal", "public"]) {
    const { r, text } = generate(input, audience);
    expect(r.code, r.err).toBe(0);
    if (audience === "internal") {
      const first = text.match(/<details>[\s\S]*?<\/details>/)?.[0] ?? "";
      expect(first).toContain(path);
      expect(first).toContain(note);
      expect(first).not.toContain('class="def"');
    }
    expect(text).toContain(
      'CSV<span class="def">（コンマ区切りの形式です。）</span>と原本<span class="def">（提出した書類です。）</span>を保存します。',
    );
    expect(text.match(/<span class="def">/g)).toHaveLength(2);
  }
});

test("用語説明は機能 ID・画面の原文・確認日を保ち、本文の初出に付く", () => {
  const m = documentModel();
  const input = {
    ...m,
    glossary: [
      { term: "CSV", meaning: "表形式のファイル" },
      { term: "2026", meaning: "年度" },
    ],
    features: m.features.map((f, i) =>
      i
        ? f
        : {
            ...f,
            id: "CSV-001",
            operations: ["CSVを出力"],
            flow: [
              { text: "「CSVを出力」を押します。", evidence: ["E1"] },
              { text: "2026 の CSV を保存します。", evidence: ["E1"] },
            ],
          },
    ),
  };
  const doc = generateDoc(input);
  for (const g of [doc, generate(input, "public"), generate(input, "internal")]) {
    expect(g.r.code, g.r.err).toBe(0);
    expect(g.text).toContain("確認日 2026-11-13");
    expect(g.text).toContain("<li>CSVを出力</li>");
    const body = section(g.text, "feature-1");
    expect(body).toContain("「CSVを出力」を押します。");
    expect(body).toContain(
      '2026<span class="def">（年度）</span> の CSV<span class="def">（表形式のファイル）</span> を保存します。',
    );
    expect(g.text.match(/class="def"/g)).toHaveLength(2);
  }
  expect(doc.text).toContain('data-label="機能 ID">CSV-001</td>');
});

test("引用符のない操作名の途中に用語説明を挿入せず、後の本文で定義する", () => {
  const m = documentModel();
  const input = {
    ...m,
    glossary: [
      { term: "CSV", meaning: "表形式" },
      { term: "保存先", meaning: "ファイルの置き場所" },
      { term: "自動保存", meaning: "編集時に記録する機能" },
    ],
    features: m.features.map((feature, i) =>
      i
        ? feature
        : {
            ...feature,
            operations: ["CSV出力", "保存", "CSV+変換"],
            flow: [
              { text: "CSV出力ボタンを押します。", evidence: ["E1"] },
              { text: "CSV+変換でCSVの保存先を選びます。", evidence: ["E1"] },
              { text: "自動保存を有効にします。", evidence: ["E1"] },
            ],
          },
    ),
  };
  for (const g of [generateDoc(input), generate(input, "public"), generate(input, "internal")]) {
    expect(g.r.code, g.r.err).toBe(0);
    const body = section(g.text, "feature-1");
    expect(body).toContain("<li>CSV出力ボタンを押します。");
    expect(body).toContain(
      '<li>CSV+変換でCSV<span class="def">（表形式）</span>の保存先<span class="def">（ファイルの置き場所）</span>を選びます。',
    );
    expect(body).toContain(
      '<li>自動保存<span class="def">（編集時に記録する機能）</span>を有効にします。',
    );
    expect(g.text.match(/class="def"/g)).toHaveLength(3);
  }
});

test("引用した原文やタグに似た入力を保ち、後の本文にだけ用語説明を添える", () => {
  const g = generate(
    visualModel({
      summary: "「『CSV』を出力」を押し、CSV を見ます。<prose>例</prose>",
      glossary: [{ term: "CSV", meaning: "表形式" }],
    }),
    "public",
  );
  expect(g.r.code, g.r.err).toBe(0);
  expect(g.text).toContain(
    '「『CSV』を出力」を押し、CSV<span class="def">（表形式）</span> を見ます。&lt;prose&gt;例&lt;/prose&gt;',
  );
  expect(g.text).not.toContain("<prose>");
});

test("用語説明は比較元の確認日・遷移表の表題と操作名を保つ", () => {
  const input = cmp([change("added", "一括申請", ["E1"])], {
    glossary: [
      { term: "CSV", meaning: "表形式" },
      { term: "10", meaning: "月" },
    ],
    features: [
      {
        name: "CSV",
        purpose: "申請を保存します。",
        flow: [{ text: "申請します。", evidence: ["E1"] }],
        states: statesOf({
          transitions: [{ from: "下書き", to: "申請中", operation: "CSVを出力", evidence: ["E1"] }],
        }),
      },
      {
        name: "確認",
        purpose: "CSV を 10 件確認します。",
        flow: [{ text: "一覧を開きます。", evidence: ["E1"] }],
      },
    ],
  });
  const g = genCmp(input, "public");
  expect(g.r.code, g.r.err).toBe(0);
  expect(g.text).toContain("確認日 2026-10-01");
  expect(g.text).toContain("<caption>CSVの遷移表</caption>");
  expect(g.text).toContain("<td>CSVを出力</td>");
  expect(section(g.text, "feature-2")).toContain(
    'CSV<span class="def">（表形式）</span> を 10<span class="def">（月）</span> 件確認します。',
  );
});

test("文書の機能一覧では列見出しを除き、本文の初出だけに定義を添える", () => {
  const m = documentModel({
    glossary: [{ term: "利用者区分", meaning: "利用できる人の分類です。" }],
  });
  m.features[0]!.purpose = "利用者区分を確認します。";
  const { r, text } = generateDoc(m);
  expect(r.code, r.err).toBe(0);
  expect(text).toContain('<th scope="col">利用者区分</th>');
  expect(text).toContain(
    '<td data-label="機能概要">利用者区分<span class="def">（利用できる人の分類です。）</span>を確認します。</td>',
  );
  expect(text.match(/<span class="def">/g)).toHaveLength(1);
});

test("見た目の規則: 用語は本文の初出で 1 回だけ定義される", () => {
  const m = withFeatures((_f, i) =>
    i === 0
      ? {
          conditions: [
            { text: "締め日前に限る。", evidence: ["E2"] },
            { text: "締め日を過ぎると受け付けない。", evidence: ["E2"] },
          ],
        }
      : {},
  );
  const g = generate(m, "public");
  const body = g.text.slice(0, g.text.indexOf('<section id="glossary">'));
  expect(body.match(/月次の申請受付の終了日/g)).toHaveLength(1);
  expect(body).toContain("締め日前に限る。");
  expect(body).toContain(
    '締め日<span class="def">（月次の申請受付の終了日）</span>を過ぎると受け付けない。',
  );
});

test("見た目の規則: 色は無彩色と強調色 1 つ、絵文字と記号の絵を出さない", () => {
  const g = generate(visualModel(), "internal");
  const css = g.text.match(/<style>([\s\S]*?)<\/style>/)![1]!;
  const chromatic = new Set(
    [...css.matchAll(/#([0-9a-f]{6})\b/gi)]
      .map((m) => m[1]!.toLowerCase())
      .filter((h) => !(h.slice(0, 2) === h.slice(2, 4) && h.slice(2, 4) === h.slice(4))),
  );
  expect(chromatic.size).toBeLessThanOrEqual(2); // 明るい配色と暗い配色に 1 色ずつ
  expect(g.text).not.toMatch(/\p{Extended_Pictographic}|[■-◿☀-➿]/u);
  expect(css).not.toMatch(/\\26A0|\\25B6/i);
});

const pictureReason = "model.summary: 絵文字か ASCII アート（罫線・記号の連続）があります";
test("見た目の規則: 本文の絵文字と ASCII アートは版 2 で拒否し、版 1 と版なしでは警告する", () => {
  for (const bad of [
    "完了しました 🎉",
    "時計 ⌚ を確認する。",
    "⏰ 締め切り",
    "+----+\n| a  |\n+----+",
    "┌──┐ の図",
    "=====取消=====",
  ]) {
    const strict = cli("validate", setup(visualModel({ summary: bad })).file);
    expect(strict.code).toBe(1);
    expect(strict.err).toContain(pictureReason);
    for (const input of [model({ summary: bad }), model({ ...STRICT, summary: bad })]) {
      const result = cli("validate", setup(input).file);
      expect(result.code).toBe(0);
      expect(result.err).toContain(`警告 ${pictureReason}`);
    }
  }
});

test("見た目の規則: すべての SVG が role=img と title を持ち、script と外部通信がない", () => {
  const g = generate(visualModel(), "internal");
  const svgs = g.text.match(/<svg\b[^>]*>/g) ?? [];
  expect(svgs.length).toBeGreaterThan(0);
  for (const tag of svgs) expect(tag).toContain('role="img"');
  expect((g.text.match(/<svg\b/g) ?? []).length).toBe(
    (g.text.match(/<svg\b[\s\S]*?<title\b/g) ?? []).length,
  );
  expect(g.text).not.toMatch(/<script|https?:\/\//i);
});

test("見た目の規則: 9 ノードを超える図は警告し、生成は止めない", () => {
  const steps = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ text: `手順${i + 1}を行う。`, evidence: ["E1"] }));
  const big = withFeatures((_f, i) => (i === 0 ? { flow: steps(10) } : {}));
  const r = generate(big, "public");
  expect(r.r.code).toBe(0);
  expect(r.r.err).toContain("9 ノード");
  const ok = withFeatures((_f, i) => (i === 0 ? { flow: steps(9) } : {}));
  expect(generate(ok, "public").r.err).not.toContain("9 ノード");
});

test("document は非掲載のストーリー図を警告せず、掲載する流れ図の警告は残す", () => {
  const m = documentModel({
    stories: Array.from({ length: 10 }, (_, i) => story({ who: `担当者${i + 1}` })),
    storiesCaption: "担当者が請求書を申請します。",
  });
  const flow = Array.from({ length: 10 }, (_, i) => ({
    text: `手順${i + 1}を行う。`,
    evidence: ["E1"],
  }));
  const input = { ...m, features: [{ ...m.features[0], flow }], examples: [] };
  const doc = generateDoc(input);
  expect(doc.r.code, doc.r.err).toBe(0);
  expect(doc.text).not.toContain('id="stories"');
  expect(doc.r.err).toContain("流れ図」: 9 ノードを超えています（10 ノード）");
  expect(doc.r.err).not.toContain("ストーリー図");
  for (const audience of ["public", "internal"]) {
    const wiki = generate(input, audience);
    expect(wiki.r.code, wiki.r.err).toBe(0);
    expect(section(wiki.text, "stories")).toContain("ストーリー図");
    expect(wiki.r.err).toContain("ストーリー図」: 9 ノードを超えています（11 ノード）");
  }
});

test("見た目の規則: 接続線の交差を生成時に報告する", () => {
  const names = ["a", "b", "c", "x", "y", "z"].map((s) => `状態${s}`);
  const transitions = ["a", "b", "c"].flatMap((s) =>
    ["x", "y", "z"].map((t) => ({
      from: `状態${s}`,
      to: `状態${t}`,
      operation: "進む",
      evidence: ["E1"],
    })),
  );
  const m = withFeatures((_f, i) =>
    i === 0
      ? {
          states: { initial: names[0], names, transitions },
          statesCaption: "この図は、6 つの状態の移り方を示します。",
        }
      : {},
  );
  const r = generate(m, "public");
  expect(r.r.code).toBe(0);
  expect(r.r.err).toContain("交差");
});

test("見た目の規則: 初期状態は色ではなく二重の枠で区別される", () => {
  const m = withFeatures((_f, i) =>
    i === 0
      ? {
          states: {
            initial: "下書き",
            names: ["下書き", "申請済み"],
            transitions: [
              { from: "下書き", to: "申請済み", operation: "申請する", evidence: ["E1"] },
            ],
          },
          statesCaption: "この図は、下書きから申請済みへの移り方を示します。",
        }
      : {},
  );
  const g = generate(m, "public");
  expect(g.r.code).toBe(0);
  expect(g.text.match(/<rect class="initial"/g)).toHaveLength(1);
});

test("見た目の規則: キャプションの $& は文字のまま出る", () => {
  const m = withFeatures((_f, i) => (i === 1 ? { flowCaption: "この図は $& を示します。" } : {}));
  const g = generate(m, "public");
  expect(g.r.code).toBe(0);
  expect(g.text).toContain("<figcaption>この図は $&amp; を示します。</figcaption>");
});

test("見た目の規則: 用語は実体参照の中には一致せず、実際の初出に意味が添わる", () => {
  const m = visualModel({
    summary: "A&B を確認し、amp を使います。",
    glossary: [{ term: "amp", meaning: "電流の単位" }],
  });
  const g = generate(m, "public");
  expect(g.r.code).toBe(0);
  expect(g.text).toContain(
    'A&amp;B を確認し、amp<span class="def">（電流の単位）</span> を使います。',
  );
});

test("版 1 では絵文字と ASCII アートを警告して生成し、版 2 では成果物を残さない", () => {
  for (const summary of ["完了しました 🎉", "=====取消====="]) {
    const v1 = generate(visualModel({ writingRules: "1", summary }), "public");
    expect(v1.r.code, v1.r.err).toBe(0);
    expect(v1.r.err).toContain(`警告 ${pictureReason}`);
    expect(v1.text).toContain(summary);
    const v2 = generate(visualModel({ summary }), "public");
    expect(v2.r.code).toBe(1);
    expect(v2.r.err).toContain(pictureReason);
    expect(existsSync(v2.out)).toBe(false);
  }
});

test("見た目の規則: 引用の中の句点は文数に数えない", () => {
  const ok = withFeatures((_f, i) =>
    i === 0 ? { flowCaption: "この図は「完了しました。」までの流れを示します。" } : {},
  );
  expect(cli("validate", setup(ok).file).code).toBe(0);
  const two = withFeatures((_f, i) =>
    i === 0 ? { flowCaption: "この図は「完了しました。」を示します。続きもあります。" } : {},
  );
  rejects(two, "model.features[0].flowCaption: 1 文で、句点で終えて書いてください");
});

test("見た目の規則: 日本語の複合語を分断せず、単独の用語にだけ説明を付ける", () => {
  const patch = {
    summary: "返却可否と未返却を確認し、返却を記録します。",
    overview: ["メール通知を設定します。"],
    glossary: [
      { term: "返却", meaning: "本を返すこと" },
      { term: "メール", meaning: "電子郵便" },
    ],
  };
  for (const g of [generate(visualModel(patch), "public"), generateDoc(documentModel(patch))]) {
    expect(g.r.code).toBe(0);
    expect(g.text).toContain(
      '返却可否と未返却を確認し、返却<span class="def">（本を返すこと）</span>を記録します。',
    );
    expect(g.text).toContain("メール通知を設定します。");
    expect(g.text).toContain("<dt>メール</dt><dd>電子郵便</dd>");
  }
});

test("見た目の規則: 英数字の用語は別の英単語の途中に一致しない", () => {
  const m = visualModel({
    summary: "paid を確認し、id を入力する。",
    glossary: [{ term: "id", meaning: "識別子" }],
  });
  const g = generate(m, "public");
  expect(g.r.code).toBe(0);
  expect(g.text).toContain('paid を確認し、id<span class="def">（識別子）</span> を入力する。');
});

// ---- 共通コア ----
test("共通コア: 提供状況が提案の機能は、提案区分を現行にできない", () => {
  const m = model();
  const bad = {
    ...m,
    features: m.features.map((f) =>
      f.availability === "proposed" ? { ...f, proposal: "current" } : f,
    ),
  };
  const r = cli("validate", setup(bad).file);
  expect(r.code).toBe(1);
  expect(r.err).toContain("proposal");
  const ok = {
    ...m,
    features: m.features.map((f) =>
      f.availability === "proposed" ? { ...f, proposal: "proposed" } : f,
    ),
  };
  expect(cli("validate", setup(ok).file).code).toBe(0);
});

test("共通コア: 提供状況が提案でない機能を、提案区分の提案にもできない", () => {
  const m = model();
  const bad = {
    ...m,
    features: m.features.map((f) =>
      f.availability === "available" ? { ...f, proposal: "proposed" } : f,
    ),
  };
  accepts({
    ...m,
    features: m.features.map((f) =>
      f.availability === "available" ? { ...f, proposal: "current" } : f,
    ),
  });
  rejects(bad, "提案区分が proposed になるのは、提供状況が proposed の機能だけです");
});

test("共通コア: 提案区分を明示しても、wiki の出力は変わらない", () => {
  const m = model();
  const explicit = {
    ...m,
    features: m.features.map((f) => ({
      ...f,
      proposal: f.availability === "proposed" ? "proposed" : "current",
    })),
  };
  expect(generate(explicit, "public").text).toBe(generate(m, "public").text);
  expect(generate(explicit, "internal").text).toBe(generate(m, "internal").text);
});

// ---- document 形式 ----
function documentModel(patch: Record<string, unknown> = {}) {
  const m = visualModel();
  return {
    ...m,
    features: [
      {
        ...m.features[0],
        id: "F-001",
        category: "申請",
        audience: "経理担当者",
      },
      {
        name: "承認",
        availability: "available",
        purpose: "申請を承認者が確認する。",
        flow: [{ text: "承認者が申請を開く。", evidence: ["E1"] }],
        flowCaption: "この図は、承認者が申請を開くまでの順序を示します。",
      },
      m.features[1],
    ],
    examples: [
      {
        id: "X1",
        feature: "請求書の申請",
        title: "締め日前に申請する",
        expected: "申請が承認者へ送られる。",
        evidence: ["E1"],
      },
      {
        id: "X2",
        feature: "承認",
        title: "承認者が不在のとき",
        expected: "代理の承認者へ回る。",
        evidence: ["E3"],
      },
    ],
    ...patch,
  };
}
function generateDoc(m: unknown, ...extra: string[]) {
  const s = setup(m);
  const r = cli("generate", s.file, "--format", "document", "--out", s.out, ...extra);
  const html = join(s.out, `${COMMIT}-document`, "index.html");
  return { ...s, r, html, text: existsSync(html) ? readFileSync(html, "utf8") : "" };
}
const section = (text: string, id: string) =>
  text.match(new RegExp(`<section id="${id}"[\\s\\S]*?</section>`))?.[0] ?? "";

test("流れ図の折返しで句読点や閉じ括弧を行頭に置かず、開き括弧を行末に置かない", () => {
  const steps = Array.from({ length: 15 }, (_, i) => "あ".repeat(i + 7) + "「返却」、貸出中です。");
  const f = model().features[0]!;
  const { r, text } = generate(
    model({ features: [{ ...f, flow: steps.map((text) => ({ text, evidence: ["E1"] })) }] }),
    "public",
  );
  expect(r.code).toBe(0);
  const lines = [...text.matchAll(/<text [^>]*>([^<]*)<\/text>/g)].map((m) => m[1]!);
  expect(lines.join("")).toBe(steps.map((s, i) => `${i + 1}. ${s}`).join(""));
  for (const line of lines) expect(line).not.toMatch(/^[、。」]|「$/);
});

// PRODUCT_GUIDE_PLAYWRIGHT_MODULE に導入済み Playwright の index.mjs を指定して実行する。
const playwrightModule = process.env.PRODUCT_GUIDE_PLAYWRIGHT_MODULE;
function browserPassed(file: string) {
  const dir = process.env.PRODUCT_GUIDE_BROWSER_RESULTS;
  if (dir) writeFileSync(join(dir, file), "", { flag: "wx" });
}
test.skipIf(!playwrightModule)(
  "ブラウザで機能一覧と流れ図を狭い画面・PC・印刷で読める",
  async () => {
    const m = documentModel();
    m.features[0]!.flow = [
      { text: "申請機能は今の申請状態を受け取ります。", evidence: ["E1"] },
      { text: "申請機能は申請状態に応じた処理結果を返します。", evidence: ["E1"] },
    ];
    const doc = generateDoc(m);
    expect(doc.r.code).toBe(0);
    const { chromium } = await import(playwrightModule!);
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ offline: true, locale: "ja-JP" });
      await page.goto(pathToFileURL(doc.html).href);
      await page.evaluate(() => document.fonts.ready);
      for (const [width, stacked] of [
        [320, true],
        [375, true],
        [704, true],
        [705, false],
        [1280, false],
      ] as const) {
        await page.setViewportSize({ width, height: 800 });
        const view = await page.evaluate(() => {
          const table = document.querySelector<HTMLTableElement>("#feature-table")!;
          const row = table.tBodies[0]!.rows[0]!;
          const range = document.createRange();
          range.selectNodeContents(row.cells[0]!);
          const diagram = document.querySelector(".diagram")!;
          return {
            pageOverflow: document.documentElement.scrollWidth - innerWidth,
            idLines: range.getClientRects().length,
            stacked: row.cells[1]!.offsetTop > row.cells[0]!.offsetTop,
            labels: [...row.cells].every((cell, i) =>
              getComputedStyle(cell, "::before").content.includes(
                table.tHead!.rows[0]!.cells[i]!.textContent!,
              ),
            ),
            diagramOverflow: diagram.scrollWidth - diagram.clientWidth,
            clipped: [...diagram.querySelectorAll("text")].some((t) => {
              const box = t.parentElement!.querySelector("rect")!.getBoundingClientRect();
              const r = t.getBoundingClientRect();
              return (
                r.left < box.left || r.right > box.right || r.top < box.top || r.bottom > box.bottom
              );
            }),
          };
        });
        expect(view).toEqual({
          pageOverflow: 0,
          idLines: 1,
          stacked,
          labels: stacked,
          diagramOverflow: 0,
          clipped: false,
        });
      }
      await page.setViewportSize({ width: 640, height: 900 });
      await page.emulateMedia({ media: "print" });
      expect(
        await page.evaluate(
          () =>
            new Set(
              [...document.querySelectorAll("#feature-table tbody tr:first-child td")].map(
                (c) => c.getBoundingClientRect().left,
              ),
            ).size,
        ),
      ).toBe(6);

      const fixture = join(root, "docs/verification-assets/product-guide/model.json");
      const wiki = cli("generate", fixture, "--audience", "public", "--out", doc.out);
      expect(wiki.code).toBe(0);
      await page.emulateMedia({ media: "screen" });
      await page.goto(pathToFileURL(wiki.out.trim()).href);
      await page.evaluate(() => document.fonts.ready);
      for (const width of [1280, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        const result = await page.evaluate(() => {
          const diagrams = [...document.querySelectorAll(".diagram")];
          const bodyWidth = document.querySelector("main p")!.clientWidth;
          const nav = document.querySelector("nav")!;
          return {
            wide: diagrams.some((d) => d.clientWidth > bodyWidth),
            scroll: diagrams.some((d) => d.scrollWidth > d.clientWidth),
            pageOverflow: document.documentElement.scrollWidth - innerWidth,
            overlap:
              getComputedStyle(nav).position === "fixed" &&
              diagrams.some(
                (d) => d.getBoundingClientRect().left < nav.getBoundingClientRect().right,
              ),
          };
        });
        expect(result).toEqual({ wide: true, scroll: false, pageOverflow: 0, overlap: false });
      }
    } finally {
      await browser.close();
    }
    browserPassed("layout.ok");
  },
);

test("document: 機能一覧が 6 つの列で出る", () => {
  const g = generateDoc(documentModel());
  expect(g.r.code).toBe(0);
  const table = g.text.match(/<table[^>]*id="feature-table"[\s\S]*?<\/table>/)?.[0] ?? "";
  const heads = [...table.matchAll(/<th scope="col">([^<]*)<\/th>/g)].map((m) => m[1]);
  expect(heads).toEqual([
    "機能 ID",
    "機能分類",
    "機能名",
    "機能概要",
    "利用者区分",
    "現状との差異",
  ]);
  expect(table).toContain("F-001");
  expect(table).toContain("経理担当者");
  expect(table).toContain("請求書の申請");
  expect(table).not.toContain("自動仕訳"); // 提案は本文の一覧に出ない
});

test("document: 受入条件は確認した代表例だけから作り、ない機能は未確定と出す", () => {
  const g = generateDoc(documentModel({ conflicts: [] }));
  expect(g.text).toContain("締め日前に申請する");
  expect(g.text).toContain("申請が承認者へ送られる。");
  // 承認の代表例は未確認の根拠だけ。受入条件に出さず、巻末へ回す
  const approve = g.text.match(/<section id="feature-2"[\s\S]*?<\/section>/)?.[0] ?? "";
  expect(approve).toContain("未確定");
  expect(approve).not.toContain("承認者が不在のとき");
  expect(section(g.text, "unconfirmed")).toContain("承認者が不在のとき");
});

test("document: 食い違いのある機能だけ受入条件を保留し、対応を再掲しない", () => {
  const m = documentModel();
  const examples = [
    { ...m.examples[0], title: "上限額を超えた", expected: "上長へ承認を依頼します。" },
    { ...m.examples[1], evidence: ["E2"] },
  ];
  const held = generateDoc({ ...m, examples });
  expect(held.r.code).toBe(0);
  expect(section(held.text, "feature-1")).toContain("<h4>受入条件</h4><p>未確定</p>");
  expect(held.text).not.toContain("上長へ承認を依頼します。");
  expect(section(held.text, "feature-2")).toContain("代理の承認者へ回る。");
  const uncertain = generateDoc({ ...m, examples: [{ ...examples[0], evidence: ["E3"] }] });
  expect(uncertain.r.code).toBe(0);
  expect(section(uncertain.text, "unconfirmed")).toContain("上限額を超えた");
  expect(uncertain.text).not.toContain("上長へ承認を依頼します。");
  const resolved = generateDoc({ ...m, examples, conflicts: [] });
  expect(resolved.r.code).toBe(0);
  expect(section(resolved.text, "feature-1")).toContain(
    "上限額を超えたとき、上長へ承認を依頼します。",
  );
});

test("document: 提案は巻末の独立した節だけに、図なしの平文で出る", () => {
  const g = generateDoc(documentModel());
  const proposed = section(g.text, "proposed");
  expect(proposed).toContain("提案（未提供）");
  expect(proposed).toContain("自動仕訳");
  expect(proposed).not.toContain("<svg");
  expect(proposed).not.toContain('class="badge"');
  const body = g.text.slice(0, g.text.indexOf('<section id="proposed"'));
  expect(body).not.toContain("自動仕訳");
  expect(g.text.indexOf('<section id="proposed"')).toBeLessThan(
    g.text.indexOf('<section id="unconfirmed"'),
  );
});

test("計画だけの提案は未確認事項に重ねず、他の未確認事項を残す", () => {
  const m = documentModel();
  const proposal = {
    name: "返却時のメール通知",
    availability: "proposed",
    purpose: "返却を会員に知らせます。",
    flow: [{ text: "返却時のメール通知を計画しています。", evidence: ["E4"] }],
    flowCaption: "返却を知らせます。",
  };
  const input = {
    ...m,
    evidence: [...evidence, { id: "E4", kind: "inferred" }],
    features: [proposal, ...m.features],
  };
  for (const g of [generateDoc(input), generate(input, "public"), generate(input, "internal")]) {
    expect(g.r.code).toBe(0);
    const proposed = section(g.text, "proposed");
    expect(proposed).toContain(proposal.name);
    expect(proposed).toContain(proposal.purpose);
    expect(proposed).not.toContain("確認できた手順はありません");
    const unconfirmed = section(g.text, "unconfirmed");
    expect(unconfirmed).not.toContain("メール通知");
    expect(unconfirmed).toContain("承認者の代理設定の有無");
  }
});

test("提案に確認済みの手順や未確認の根拠があれば、未確定の手順を巻末に残す", () => {
  const m = documentModel();
  const g = generateDoc({
    ...m,
    evidence: [...evidence, { id: "E4", kind: "inferred" }],
    features: [
      ...m.features,
      {
        name: "明細の出力",
        availability: "proposed",
        purpose: "明細を出力します。",
        flow: [
          { text: "明細を選びます。", evidence: ["E1"] },
          { text: "明細を印刷します。", evidence: ["E4"] },
        ],
        flowCaption: "明細を選びます。",
      },
      {
        name: "明細の共有",
        availability: "proposed",
        purpose: "明細を共有します。",
        flow: [{ text: "共有先を選びます。", evidence: ["E3"] }],
        flowCaption: "共有先を選びます。",
      },
    ],
  });
  expect(g.r.code).toBe(0);
  expect(section(g.text, "proposed")).toContain("明細を選びます。");
  const unconfirmed = section(g.text, "unconfirmed");
  expect(unconfirmed).toContain("明細を印刷します。");
  expect(unconfirmed).toContain("共有先を選びます。");
});

test("document: 推測と未確認は巻末の「確認できていない事項」に平文で出る", () => {
  const g = generateDoc(documentModel());
  const un = section(g.text, "unconfirmed");
  expect(un).toContain("確認できていない事項");
  expect(un).toContain("承認者の代理設定の有無");
});

test("document: 本文に根拠が出ず、internal の付録も作られない", () => {
  const g = generateDoc(documentModel());
  expect(g.text).not.toContain("src/invoice/submit.ts");
  expect(g.text).not.toContain("submitInvoice");
  expect(g.text).not.toContain(COMMIT);
  expect(g.text).not.toContain("<details");
  expect(g.text).not.toContain("根拠を表示");
  expect(existsSync(join(g.out, `${COMMIT}-internal`))).toBe(false);
  expect(
    cli("generate", g.file, "--format", "document", "--audience", "internal", "--out", g.out).code,
  ).toBe(2);
});

test("document: 内部情報の走査が掛かる", () => {
  const r = generateDoc(
    documentModel({ summary: "経理担当者が src/invoice/submit.ts を確認する。" }),
  );
  expect(r.r.code).toBe(1);
  expect(r.r.err).toContain("public に出せない内部情報");
  expect(r.text).toBe("");
});

test("document: 見た目の規則と文書規則の検査が掛かり、版 2 を要求する", () => {
  const g = generateDoc(documentModel());
  expect(g.text).toContain("この文書でわかること");
  expect(g.text).toContain("<nav");
  expect(g.text).toContain('<svg role="img"');
  expect(g.text).toContain(
    "<figcaption>この図は、承認者が申請を開くまでの順序を示します。</figcaption>",
  );
  const old = generateDoc(documentModel({ writingRules: "1" }));
  expect(old.r.code).toBe(1);
  expect(old.r.err).toContain("writingRules");
  const vague = generateDoc(documentModel({ summary: "適宜、確認する。" }));
  expect(vague.r.code).toBe(1);
});

test("document: 現状との差異は変更点から決まる。比較元がなければ比較なしと出す", () => {
  const none = generateDoc(documentModel());
  expect(section(none.text, "feature-list")).toContain("比較なし");
  const input = setup(
    cmp(
      [change("changed", "請求書の申請", ["E1", "B1"])],
      documentModel({ evidence: cmpEvidence }),
    ),
  );
  const result = cli("generate", input.file, "--format", "document", "--out", input.out);
  expect(result.code, result.err).toBe(0);
  const html = readFileSync(join(input.out, `${COMMIT}-vs-${BASE}-document`, "index.html"), "utf8");
  expect(section(html, "feature-list")).toContain('data-label="現状との差異">変更</td>');
  expect(section(html, "feature-list")).toContain('data-label="現状との差異">記載なし</td>');
});

test("機能名の空白差があっても変更点と保留を同じ機能に反映する", () => {
  const feature = "請求書の申請 ";
  const m = documentModel({
    evidence: cmpEvidence,
    conflicts: [{ ...STRICT.conflicts[0], feature }],
  });
  const input = setup(cmp([change("added", feature, ["E1"])], m));
  const result = cli("generate", input.file, "--format", "document", "--out", input.out);
  expect(result.code, result.err).toBe(0);
  const html = readFileSync(join(input.out, `${COMMIT}-vs-${BASE}-document`, "index.html"), "utf8");
  expect(section(html, "feature-list")).toContain('data-label="現状との差異">追加</td>');
  expect(section(html, "feature-1")).toContain("<h4>受入条件</h4><p>未確定</p>");
  expect(html).not.toContain(m.examples[0].expected);
});

test("機能名の空白差を宣言、ストーリー、代表例で統一する", () => {
  const m = documentModel({ conflicts: [] });
  const input = {
    ...m,
    features: [{ ...m.features[0], name: "　請求書の申請" }],
    examples: [{ ...m.examples[0], feature: "請求書の申請\t" }],
    stories: [story({ features: ["請求書の申請 "] })],
    storiesCaption: "この図は申請の目的を示します。",
  };
  const doc = generateDoc(input);
  expect(doc.r.code, doc.r.err).toBe(0);
  expect(section(doc.text, "feature-1")).toContain(m.examples[0].expected);
  const wiki = generate(input, "public");
  expect(wiki.r.code, wiki.r.err).toBe(0);
  expect(section(wiki.text, "stories")).toContain("請求書の申請");
  expect(wiki.text).not.toContain("　請求書の申請");
});

test("document: 単体 HTML で、script と外部通信がなく、Word と PDF は出さない", () => {
  const g = generateDoc(documentModel());
  expect(g.text).not.toMatch(/<script|https?:\/\//i);
  const files = readdirSync(join(g.out, `${COMMIT}-document`));
  expect(files).toEqual(["index.html"]);
});

test("document: wiki の出力は document の導入で変わらない", () => {
  const m = model();
  const withFields = {
    ...m,
    features: m.features.map((f) => ({ ...f, id: "F-9", category: "分類", audience: "全員" })),
  };
  expect(generate(withFields, "public").text).toBe(generate(m, "public").text);
});

test("document: 推測が 1 件でも混ざる代表例は、受入条件に出ない", () => {
  const m = documentModel({ conflicts: [] });
  const mixed = {
    ...m,
    examples: [{ ...m.examples[0]!, evidence: ["E1", "E3"] }],
  };
  const g = generateDoc(mixed);
  expect(g.r.code).toBe(0);
  const apply = g.text.match(/<section id="feature-1"[\s\S]*?<\/section>/)?.[0] ?? "";
  expect(apply).toContain("未確定");
  expect(section(g.text, "unconfirmed")).toContain("締め日前に申請する");
  expect(section(g.text, "unconfirmed")).toContain("申請が承認者へ送られる。");
});

test("document: 提供状況が開発中の機能は、一覧と要件にその状態が出る", () => {
  const m = documentModel();
  const dev = {
    ...m,
    features: m.features.map((f) =>
      f.name === "承認" ? { ...f, availability: "in-development" } : f,
    ),
  };
  const g = generateDoc(dev);
  expect(g.r.code).toBe(0);
  expect(section(g.text, "feature-list")).toContain("承認（開発中）");
  expect(g.text.match(/<section id="feature-2"[\s\S]*?<\/h3>/)?.[0]).toContain("開発中");
  expect(section(generateDoc(documentModel()).text, "feature-list")).not.toContain("（利用可能）");
});

test("document: 非掲載の比較情報は検査せず、変更状態と未確認の説明を残す", () => {
  const compare = (id: string, summary: string) => {
    const input = setup(
      cmp(
        [
          {
            ...change("added", "請求書の申請", [id]),
            summary,
          },
          change("removed", "submitInvoice", ["B1"]),
        ],
        documentModel({
          baseline: { commit: BASE, versionName: "submitInvoice", confirmedOn: "2026-10-01" },
          evidence: cmpEvidence,
        }),
      ),
    );
    const result = cli("generate", input.file, "--format", "document", "--out", input.out);
    return { ...input, result };
  };
  const ok = compare("E1", "submitInvoice");
  expect(ok.result.code, ok.result.err).toBe(0);
  const html = readFileSync(join(ok.out, `${COMMIT}-vs-${BASE}-document`, "index.html"), "utf8");
  expect(section(html, "feature-list")).toContain('data-label="現状との差異">追加</td>');
  expect(html).not.toContain("submitInvoice");
  const pending = compare("E3", "代理申請を追加しました。");
  expect(pending.result.code, pending.result.err).toBe(0);
  const bad = compare("E3", "submitInvoice");
  expect(bad.result.code).toBe(1);
  expect(bad.result.err).toMatch(
    /出力\.unconfirmed\[\d+\]: 登録済みの内部情報を含みます（根拠 E1 の symbol）/,
  );
  expect(existsSync(bad.out)).toBe(false);
});

test("document: 非掲載の提案の操作名を除き、本文・巻末に残る記述は検査する", () => {
  const m = documentModel();
  const proposal = {
    ...m.features[2],
    operations: ["submitInvoice"],
    flowCaption: "submitInvoice です。",
  };
  const input = (patch: object) => ({
    ...m,
    features: [...m.features.slice(0, 2), { ...proposal, ...patch }],
  });
  const doc = generateDoc(input({}));
  expect(doc.r.code, doc.r.err).toBe(0);
  expect(doc.text).toBe(generateDoc(m).text);
  const wiki = generate(input({}), "public");
  expect(wiki.r.code).toBe(1);
  expect(wiki.r.err).toContain("出力.proposed[0].operations[0]: 登録済みの内部情報を含みます");
  for (const [patch, path] of [
    [{ purpose: "submitInvoice" }, "proposed[0].purpose"],
    [{ conditions: [{ text: "submitInvoice", evidence: ["E3"] }] }, "unconfirmed["],
  ] as const) {
    const bad = generateDoc(input(patch));
    expect(bad.r.code).toBe(1);
    expect(bad.r.err).toContain("出力." + path);
    expect(bad.r.err).toContain("登録済みの内部情報を含みます（根拠 E1 の symbol）");
    expect(existsSync(bad.out)).toBe(false);
  }
});

test("document: 食い違いの件数と巻末への案内を冒頭にだけ表示する", () => {
  const { feature: _, ...other } = STRICT.conflicts[0];
  const both = [...STRICT.conflicts, { ...other, scope: "out-of-scope" }];
  for (const count of [0, 1, 2]) {
    const doc = generateDoc(documentModel({ conflicts: both.slice(0, count) }));
    expect(doc.r.code, doc.r.err).toBe(0);
    expect(doc.text.match(/id="conflict-notice"/g) ?? []).toHaveLength(count ? 1 : 0);
    if (!count) continue;
    const head = doc.text.slice(doc.text.indexOf("<header>"), doc.text.indexOf("<nav"));
    expect(head).toContain(`食い違いが ${count} 件あります`);
    expect(head).toContain('href="#conflicts"');
    expect(section(doc.text, "conflicts")).toContain(other.summary);
  }
});

test("document: 表示しないストーリーは走査せず、巻末に残る未確認の話は検査する", () => {
  const base = documentModel({
    evidence: [{ ...evidence[0], symbol: "API" }, ...evidence.slice(1)],
  });
  const plain = generateDoc(base);
  expect(plain.r.code, plain.r.err).toBe(0);
  for (const [who, storiesCaption, field] of [
    ["経理担当者", "API で申請します。", "storiesCaption"],
    ["API 担当者", "担当者が申請します。", "stories[0].who"],
  ] as const) {
    const input = { ...base, stories: [story({ who })], storiesCaption };
    const doc = generateDoc(input);
    expect(doc.r.code, doc.r.err).toBe(0);
    expect(doc.text).toBe(plain.text);
    const wiki = generate(input, "public");
    expect(wiki.r.code).toBe(1);
    expect(wiki.r.err).toContain(
      `出力.${field}: 登録済みの内部情報を含みます（根拠 E1 の symbol）`,
    );
  }
  const pending = (who: string) =>
    generateDoc({
      ...base,
      stories: [story({ who, evidence: ["E3"] })],
      storiesCaption: "担当者が申請します。",
    });
  const ok = pending("代理担当者");
  expect(ok.r.code, ok.r.err).toBe(0);
  expect(section(ok.text, "unconfirmed")).toContain("ストーリー: 代理担当者");
  const bad = pending("API 担当者");
  expect(bad.r.code).toBe(1);
  expect(bad.r.err).toMatch(
    /出力\.unconfirmed\[\d+\]: 登録済みの内部情報を含みます（根拠 E1 の symbol）/,
  );
  expect(existsSync(bad.out)).toBe(false);
});

test("wiki: document 用の項目は、投影に入らず、走査にも掛からない", () => {
  const m = model();
  const withExample = {
    ...m,
    features: m.features.map((f) =>
      f.name === "請求書の申請" ? { ...f, id: "submitInvoice" } : f,
    ),
    examples: [
      {
        id: "submitInvoice",
        feature: "請求書の申請",
        title: "締め日前に申請する",
        expected: "送られる。",
        evidence: ["E1"],
      },
    ],
  };
  const g = generate(withExample, "public");
  expect(g.r.code).toBe(0);
  expect(g.text).toBe(generate(m, "public").text);
});

test("document: 機能分類と利用者区分も、文書規則と絵文字の検査を受ける", () => {
  for (const patch of [{ category: "申請😀" }, { audience: "適宜、担当者など" }]) {
    const m = documentModel();
    const bad = { ...m, features: m.features.map((f, i) => (i === 0 ? { ...f, ...patch } : f)) };
    const r = cli("validate", setup(bad).file);
    expect(r.code).toBe(1);
    expect(r.err).toContain("model.features[0].");
  }
});

test("document: 提案の機能の代表例は、受入条件にも巻末にも出ない", () => {
  const m = documentModel();
  const g = generateDoc({
    ...m,
    examples: [
      ...m.examples,
      {
        id: "X9",
        feature: "自動仕訳",
        title: "自動で仕訳するとき",
        expected: "仕訳が作られる。",
        evidence: ["E3"],
      },
    ],
  });
  expect(g.r.code).toBe(0);
  expect(g.text).not.toContain("自動で仕訳するとき");
});

test("document: 代表例の ID は公開の投影に出ず、短縮コミットに似た ID でも拒否されない", () => {
  const m = documentModel({ conflicts: [] });
  const g = generateDoc({
    ...m,
    examples: [{ ...m.examples[0]!, id: "X-deadbee" }, m.examples[1]!],
  });
  expect(g.r.code).toBe(0);
  expect(section(g.text, "feature-1")).toContain("締め日前に申請する");
  expect(g.text).not.toContain("X-deadbee");
});

test("document: 機能 ID の空白差を表示と自動採番との重複検査で揃える", () => {
  const m = documentModel();
  const input = (id: string) => ({
    ...m,
    features: m.features.map((f, i) => (i === 0 ? { ...f, id } : f)),
  });
  const bad = cli("validate", setup(input(" F-002　")).file);
  expect(bad.code).toBe(1);
  expect(bad.err).toContain("機能 ID「F-002」が重複");
  const doc = generateDoc(input(" F\t 001 "));
  expect(doc.r.code, doc.r.err).toBe(0);
  expect(section(doc.text, "feature-list")).toContain('data-label="機能 ID">F 001</td>');
});

test("document: 機能 ID の重複は、省略時の連番との衝突も含めて拒否する", () => {
  const m = documentModel();
  const dup = { ...m, features: m.features.map((f, i) => (i === 1 ? { ...f, id: "F-001" } : f)) };
  const r = cli("validate", setup(dup).file);
  expect(r.code).toBe(1);
  expect(r.err).toContain("重複");
  // 先頭が F-002 を明示し、次が省略（連番で F-002）
  const clash = { ...m, features: m.features.map((f, i) => (i === 0 ? { ...f, id: "F-002" } : f)) };
  rejects(clash, "機能 ID「F-002」が重複しています");
  expect(cli("validate", setup(documentModel()).file).code).toBe(0);
});

const routedModel = (steps: readonly Record<string, unknown>[]) => {
  const m = documentModel();
  return {
    ...m,
    features: m.features.map((f, i) =>
      i ? f : { ...f, flow: steps.map((s) => ({ evidence: ["E1"], ...s })) },
    ),
  };
};
const lanes = [
  { actor: "申請者", text: "申請を送る。" },
  { actor: "承認者", text: "内容を確認する。" },
  { actor: "申請者", text: "結果を受け取る。" },
];
const processSteps = [
  { actor: "申請者", input: "原票", output: "申請書", text: "申請を送る。" },
  { actor: "承認者", input: "申請書", output: "承認結果", text: "内容を確認する。" },
];
const messages = [
  { from: "申請者", to: "受付窓口", text: "申請を送る。" },
  { from: "受付窓口", to: "申請者", text: "受付番号を返す。" },
];
test("図の内容を除外・保留したら元のキャプションを載せず、変更のない図では残す", () => {
  const m = documentModel();
  const story = { who: "経理担当者", features: ["請求書の申請"] };
  const input = {
    ...m,
    stories: [
      { ...story, purpose: "請求書を出す", evidence: ["E1"] },
      { ...story, purpose: "代理で提出する", evidence: ["E3"] },
    ],
    storiesCaption: "代理で提出できます。",
    features: [
      {
        ...m.features[0],
        decision: decisionTree(),
        decisionCaption: "上長へ承認を依頼します。",
        states: statesOf({
          transitions: [
            { from: "下書き", to: "申請中", operation: "申請する", evidence: ["E1"] },
            { from: "申請中", to: "承認済み", operation: "承認する", evidence: ["E3"] },
          ],
        }),
        statesCaption: "申請は承認済みになります。",
      },
      ...m.features.slice(1),
    ],
  };
  const doc = generateDoc(input);
  for (const g of [generate(input, "public"), generate(input, "internal"), doc]) {
    expect(g.r.code).toBe(0);
    const captions = g.text.match(/<figcaption>.*?<\/figcaption>/g) ?? [];
    expect(captions.join("")).not.toMatch(
      /上長へ承認を依頼|申請から通知まで|申請は承認済み|代理で提出/,
    );
    const feature = section(g.text, "feature-1");
    const checkFigure = (
      html: string,
      kind: string,
      caption: string,
      retained: string[],
      excluded: string[],
    ) => {
      const figure =
        html.match(/<figure .*?<\/figure>/gs)?.find((f) => f.includes("の" + kind + "</title>")) ??
        "";
      const svg = figure.match(/<svg .*?<\/svg>/s)?.[0].replace(/<[^>]*>/g, "") ?? "";
      const alternative =
        kind === "流れ図"
          ? (html.match(/<ol>.*?<\/ol>/s)?.[0] ?? "")
          : (figure.split("</figcaption>")[1] ?? "");
      expect(figure.match(/<figcaption>(.*?)<\/figcaption>/s)?.[1]).toContain(caption);
      for (const value of retained) {
        expect(svg).toContain(value);
        expect(alternative).toContain(value);
      }
      for (const value of excluded) {
        expect(svg).not.toContain(value);
        expect(alternative).not.toContain(value);
      }
      return alternative;
    };
    checkFigure(
      feature,
      "流れ図",
      "1 件の手順",
      ["「申請する」を押す。"],
      ["通知される", "申請から通知まで"],
    );
    const table = checkFigure(
      feature,
      "状態遷移図",
      "1 件の遷移",
      ["下書き", "申請する", "申請中"],
      ["承認済み", "承認する"],
    );
    expect(table).toContain("<tbody><tr><td>下書き</td><td>申請する</td><td>申請中</td>");
    expect(table.match(/<tbody>.*?<\/tbody>/s)?.[0].match(/<tr>/g)).toHaveLength(1);
    const held = "必要な対応は確定していません";
    expect(feature).toContain("<h4>必要な対応</h4><p>" + held);
    checkFigure(
      feature,
      "判断図",
      held,
      ["締め日前ですか。", held],
      ["上長へ承認を依頼", "そのまま申請する。", "翌月分として申請する。"],
    );
    checkFigure(
      section(g.text, "feature-2"),
      "流れ図",
      "承認者が申請を開くまで",
      ["承認者が申請を開く。"],
      [],
    );
    const stories = section(g.text, "stories");
    if (g === doc) expect(stories).toBe("");
    else checkFigure(stories, "ストーリー図", "1 件のストーリー", ["請求書を出す"], ["代理で提出"]);
  }
});

test("未確認の注意書きは採番せず、本文と図の手順を1から揃える", () => {
  const gap = { actor: "窓口", text: "原票を受け取る。", evidence: ["E3"] };
  const m = routedModel([gap, ...lanes, gap]);
  for (const g of [generate(m, "public"), generateDoc(m)]) {
    expect(g.r.code).toBe(0);
    const html = section(g.text, "feature-1");
    const list = html.match(/<ol>.*?<\/ol>/s)?.[0] ?? "";
    expect(list.match(/<li>/g)).toHaveLength(lanes.length);
    expect(list).not.toContain("確認できていない手順");
    expect(html.match(/確認できていない手順/g)).toHaveLength(2);
    const svg = html.match(/<svg .*?<\/svg>/s)?.[0].replace(/<[^>]*>/g, "");
    lanes.forEach((step, i) => expect(svg).toContain(`${i + 1}. ${step.text}`));
  }
});

test("担当、受け渡し、送受信は通常の流れと同じ入力から一つの図にする", () => {
  for (const [steps, kind, detail] of [
    [lanes, "スイムレーン図", "申請者"],
    [processSteps, "工程図", "出力：申請書"],
    [messages, "シーケンス図", "受付窓口 → 申請者"],
  ] as const) {
    const m = routedModel(steps);
    for (const g of [generate(m, "public"), generateDoc(m)]) {
      expect(g.r.code).toBe(0);
      const html = section(g.text, "feature-1");
      expect(html).toContain(`<h4>${kind}</h4>`);
      expect(html).toContain("の" + kind + "</title>");
      expect(html).toContain(detail);
      expect(html.match(/<svg /g)?.length).toBe(1);
      expect(html.match(/class="edge"/g)?.length).toBe(steps === messages ? 2 : steps.length - 1);
      expect(g.text).not.toMatch(/<script|https?:\/\//);
    }
  }
});
test("担当や送受信者の空白の違いだけで別の列を作らず、自己送信は拒否する", () => {
  const request = { ...messages[0], from: " 経理 部" };
  rejects(routedModel([{ ...request, to: "経理  部　" }]), "送信元と宛先を分けてください");
  accepts(routedModel([{ ...request, to: "経理部" }]));

  const m = routedModel([lanes[0], { ...lanes[2], actor: "　申請者\t" }]);
  for (const g of [generate(m, "public"), generateDoc(m)]) {
    expect(g.r.code, g.r.err).toBe(0);
    const html = section(g.text, "feature-1");
    expect(html.match(/［申請者］/g)).toHaveLength(2);
    expect(html.match(/font-weight="600">申請者<\/text>/g)).toHaveLength(1);
    expect(html).not.toContain("　申請者");
  }
});

test("図に必要な情報の欠落・混在と不一致を拒否する", () => {
  for (const [steps, why] of [
    [[lanes[0], { text: "確認する。" }], "担当"],
    [[{ ...lanes[0], group: ["窓口"] }], "業務区分"],
    [[{ ...messages[0], actor: "申請者" }], "送受信"],
    [[{ ...messages[0], to: "申請者" }], "送信元"],
    [[processSteps[0], { ...processSteps[1], input: "別紙" }], "前工程"],
    [[{ ...processSteps[0], output: "" }], "空でない文字列"],
  ] as const) {
    const r = cli("validate", setup(routedModel(steps)).file);
    expect(r.code).not.toBe(0);
    expect(r.err).toContain(why);
  }
});
test("新しい図も未確認の中間手順を飛び越さない", () => {
  const m = routedModel(lanes);
  const g = generateDoc({
    ...m,
    features: m.features.map((f, i) =>
      i ? f : { ...f, flow: lanes.map((s, j) => ({ ...s, evidence: [j === 1 ? "E3" : "E1"] })) },
    ),
  });
  expect(g.r.code).toBe(0);
  expect(section(g.text, "feature-1")).not.toContain("<svg");
});

test("公開版は送信元に根拠のパスを含むと生成を拒否する", () => {
  expect(generate(routedModel([messages[0]]), "public").r.code).toBe(0);
  const leak = generate(routedModel([{ ...messages[0], from: "src/invoice/submit.ts" }]), "public");
  expect(leak.r.code).toBe(1);
  expect(leak.r.err).toContain(
    "出力.current[0].flow[0].from: 登録済みの内部情報を含みます（根拠 E1 の path）",
  );
  expect(existsSync(leak.out)).toBe(false);
});

test.skipIf(!playwrightModule)("スイムレーン・工程・送受信をブラウザで検査する", async () => {
  const { chromium } = await import(playwrightModule!);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ offline: true, locale: "ja-JP" });
    const names = ["WWWWWWWWWWWW", "MMMMMMMMMMMM担当"];
    const wideLanes = lanes.map((s, i) => ({
      ...s,
      actor: names[i % 2],
      text: names[i % 2].repeat(2) + "を選びます。",
    }));
    const wideMessages = messages.map((s, i) => ({ ...s, from: names[i], to: names[1 - i] }));
    for (const steps of [lanes, processSteps, messages, wideLanes, wideMessages]) {
      const m = routedModel(steps);
      for (const g of [generateDoc(m), generate(m, "public")]) {
        expect(g.r.code).toBe(0);
        await page.goto(pathToFileURL(g.html).href);
        await page.evaluate(() => document.fonts.ready);
        const diagram = page.locator("#feature-1 .diagram").first();
        await diagram.focus();
        for (const width of [320, 375, 1280, 794]) {
          await page.setViewportSize({ width, height: 900 });
          await page.emulateMedia({ media: width === 794 ? "print" : "screen" });
          const result = await diagram.evaluate((el: HTMLElement) => {
            const svg = el.querySelector("svg")!;
            const vb = svg.viewBox.baseVal;
            return {
              overflow: Math.max(
                document.documentElement.scrollWidth - innerWidth,
                el.scrollWidth - el.clientWidth,
              ),
              clipped: [...svg.querySelectorAll("text")].some((t) => {
                const r = t.getBBox();
                const box = t.parentElement!.querySelector("rect")?.getBBox() ?? vb;
                return (
                  r.x < box.x ||
                  r.x + r.width > box.x + box.width ||
                  r.y < box.y ||
                  r.y + r.height > box.y + box.height
                );
              }),
              arrows: [...svg.querySelectorAll("polyline")].map((p) =>
                Math.sign(p.points.getItem(p.points.length - 1).x - p.points.getItem(0).x),
              ),
            };
          });
          expect(result.overflow).toBe(0);
          expect(result.clipped).toBe(false);
          expect(result.arrows).toEqual(steps === processSteps ? [0] : [1, -1]);
        }
        await page.emulateMedia({ media: "screen" });
      }
    }
  } finally {
    await browser.close();
  }
  browserPassed("diagrams.ok");
});
