import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "../..");
const run = resolve(root, "lib/bun/run");
const script = resolve(root, "skills/ui-grill-with-docs/scripts/sheet.ts");

const SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0L10 10"/></svg>';

function question(extra: Record<string, unknown> = {}) {
  return {
    id: "layout",
    title: "一覧のレイアウト",
    prompt: "どちらを優先しますか？",
    type: "single",
    context: ["一覧は商品を並べる画面です。"],
    recommendation: "リスト表示を推奨します。",
    choices: [
      { id: "list", label: "リスト", consequence: "名前を読み比べやすい。", recommended: true },
      { id: "grid", label: "グリッド", consequence: "画像を見比べやすい。" },
    ],
    ...extra,
  };
}

function generate(round: unknown) {
  const dir = mkdtempSync(join(tmpdir(), "ui-grill-sheet-"));
  const input = join(dir, "round.json");
  const output = join(dir, "sheet.html");
  writeFileSync(input, JSON.stringify(round));
  const p = Bun.spawnSync([run, "run", script, "generate", input, output], {
    stderr: "pipe",
    stdout: "pipe",
  });
  let html = "";
  try {
    html = readFileSync(output, "utf8");
  } catch {}
  return { code: p.exitCode, err: p.stderr.toString(), html };
}

const round = (questions: unknown[], extra: Record<string, unknown> = {}) => ({
  sessionId: "s1",
  roundId: "r1",
  title: "テスト",
  questions,
  ...extra,
});

function roundData(html: string) {
  const match = html.match(/<script id="round-data" type="application\/json">([\s\S]*?)<\/script>/);
  expect(match, "round-data script").not.toBeNull();
  return JSON.parse(match![1]!);
}

test("valid_round_generates_a_self_contained_sheet_with_figure_outside_the_question_json", () => {
  const result = generate(round([question({ figure: { svg: SVG, caption: "対角線の図" } })]));
  expect(result.code, result.err).toBe(0);
  const data = roundData(result.html);
  expect(data.sessionId).toBe("s1");
  expect(data.questions[0].context).toEqual(["一覧は商品を並べる画面です。"]);
  // The raw SVG never enters the JSON that drafts compare against.
  expect(JSON.stringify(data)).not.toContain("<svg");
  expect(JSON.stringify(data)).not.toContain("M0 0L10 10");
  expect(data.questions[0].figure.caption).toBe("対角線の図");
  expect(data.questions[0].figure.digest).toMatch(/^[0-9a-f]{12}$/);
  const template = result.html.match(/<template id="figure-layout">([\s\S]*?)<\/template>/);
  expect(template, "figure template").not.toBeNull();
  const src = template![1]!.match(/<img[^>]*src="data:image\/svg\+xml;base64,([A-Za-z0-9+/=]+)"/);
  expect(src, "data URL img").not.toBeNull();
  expect(Buffer.from(src![1]!, "base64").toString("utf8")).toBe(SVG);
  expect(result.html).not.toMatch(/https?:\/\/(?!www\.w3\.org)/);
});

test("angle_brackets_in_user_text_cannot_close_the_data_script", () => {
  const result = generate(round([question({ prompt: "</script><b>x" })], { title: "</script>" }));
  expect(result.code, result.err).toBe(0);
  expect(result.html).not.toContain("</script><b>x");
  expect(roundData(result.html).questions[0].prompt).toBe("</script><b>x");
});

const rejected: [string, unknown, string][] = [
  ["missing context", question({ context: undefined }), "layout"],
  ["empty context list", question({ context: [] }), "context"],
  ["blank context paragraph", question({ context: ["  "] }), "context"],
  [
    "blank consequence",
    question({ choices: [{ id: "a", label: "A", consequence: "  " }] }),
    "consequence",
  ],
  ["missing consequence", question({ choices: [{ id: "a", label: "A" }] }), "consequence"],
  ["single without choices", question({ choices: [] }), "choices"],
  ["text with choices", question({ type: "text" }), "choices"],
  ["unknown type", question({ type: "radio" }), "type"],
  ["blank recommendation", question({ recommendation: " " }), "recommendation"],
  ["figure without caption", question({ figure: { svg: SVG, caption: " " } }), "caption"],
  ["unsafe id", question({ id: 'a"b' }), "id"],
];
for (const [name, q, message] of rejected)
  test(`schema_rejects_${name.replaceAll(" ", "_")}`, () => {
    const result = generate(round([q]));
    expect(result.code).toBe(1);
    expect(result.err).toContain(message);
    expect(result.html).toBe("");
  });

test("schema_rejects_duplicate_question_ids", () => {
  const result = generate(round([question(), question()]));
  expect(result.code).toBe(1);
  expect(result.err).toContain("duplicate");
});

test("text_question_without_choices_is_valid", () => {
  const result = generate(round([question({ id: "free", type: "text", choices: [] })]));
  expect(result.code, result.err).toBe(0);
});

const unsafeSvg: [string, string, string][] = [
  ["script element", `<svg><script>alert(1)</script></svg>`, "script"],
  ["event attribute", `<svg><path d="M0 0" onload="x()"/></svg>`, "onload"],
  ["foreignObject", `<svg><foreignObject><iframe/></foreignObject></svg>`, "foreignObject"],
  ["style element", `<svg><style>*{}</style></svg>`, "style"],
  ["style attribute", `<svg><path d="M0 0" style="fill:red"/></svg>`, "style"],
  ["animation", `<svg><path d="M0 0"><set attributeName="d" to="x"/></path></svg>`, "set"],
  ["external href", `<svg><use href="https://example.com/a.svg#x"/></svg>`, "href"],
  ["javascript uri", `<svg><a href="javascript:alert(1)"><path d="M0 0"/></a></svg>`, "a"],
  ["data uri image", `<svg><image href="data:image/png;base64,AAAA"/></svg>`, "image"],
  ["external css url", `<svg><path d="M0 0" fill="url(https://example.com/x)"/></svg>`, "url"],
  ["doctype", `<!DOCTYPE svg [<!ENTITY x "y">]><svg/>`, "DOCTYPE"],
  ["processing instruction", `<?xml-stylesheet href="a.css"?><svg/>`, "processing"],
  ["char reference in attribute", `<svg><use href="&#106;avascript:x"/></svg>`, "&"],
  ["unclosed element", `<svg><g></svg>`, "malformed"],
  ["two roots", `<svg/><svg/>`, "malformed"],
  ["not svg", `<div/>`, "svg"],
];
for (const [name, svg, message] of unsafeSvg)
  test(`svg_check_rejects_${name.replaceAll(" ", "_")}`, () => {
    const result = generate(round([question({ figure: { svg, caption: "図" } })]));
    expect(result.code).toBe(3);
    expect(result.err).toContain(message);
    expect(result.html).toBe("");
  });

test("svg_check_accepts_same_document_references_and_the_word_script_in_text", () => {
  const svg =
    '<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 20 20"><defs><clipPath id="c"><rect width="5" height="5"/></clipPath><symbol id="s"><path d="M0 0L1 1"/></symbol></defs><g clip-path="url(#c)"><use xlink:href="#s" x="1" y="1"/><text x="2" y="9" font-size="4">script &amp; style</text></g></svg>';
  const result = generate(round([question({ figure: { svg, caption: "図" } })]));
  expect(result.code, result.err).toBe(0);
});

test("mockup_html_is_inserted_as_a_template_and_unsafe_mockups_are_rejected", () => {
  const ok = generate(round([question({ mockup: '<div class="comparison">A</div>' })]));
  expect(ok.code, ok.err).toBe(0);
  expect(ok.html).toContain(
    '<template id="visual-layout"><div class="comparison">A</div></template>',
  );
  for (const mockup of [
    "<script>x</script>",
    '<p onclick="x()">a</p>',
    '<a href="https://example.com">a</a>',
  ])
    expect(generate(round([question({ mockup })])).code, mockup).toBe(1);
});
