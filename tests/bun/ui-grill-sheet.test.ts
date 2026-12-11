import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "../..");

const temporaryDirectories: string[] = [];
afterAll(() => {
  for (const dir of temporaryDirectories) rmSync(dir, { recursive: true, force: true });
});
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
  temporaryDirectories.push(dir);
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

const noContext = "question layout: context must be a non-empty list";
const noConsequence = "question layout: choice a needs a consequence";
const rejected: [string, unknown, string][] = [
  ["missing context", question({ context: undefined }), noContext],
  ["empty context list", question({ context: [] }), noContext],
  ["blank context paragraph", question({ context: ["  "] }), noContext],
  [
    "blank consequence",
    question({ choices: [{ id: "a", label: "A", consequence: "  " }] }),
    noConsequence,
  ],
  ["missing consequence", question({ choices: [{ id: "a", label: "A" }] }), noConsequence],
  ["single without choices", question({ choices: [] }), "choices must not be empty"],
  ["text with choices", question({ type: "text" }), "a text question must have no choices"],
  ["unknown type", question({ type: "radio" }), "type must be single, multiple, or text"],
  [
    "blank recommendation",
    question({ recommendation: " " }),
    "recommendation must be a non-empty string",
  ],
  [
    "figure without caption",
    question({ figure: { svg: SVG, caption: " " } }),
    "figure.caption must be a non-empty string",
  ],
  ["unsafe id", question({ id: 'a"b' }), "id must match"],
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

test("mockup_html_is_inserted_as_a_template", () => {
  const ok = generate(round([question({ mockup: '<div class="comparison">A</div>' })]));
  expect(ok.code, ok.err).toBe(0);
  expect(ok.html).toContain(
    '<template id="visual-layout"><div class="comparison">A</div></template>',
  );
});

const unsafeMockups: [string, string][] = [
  ["script element", "<script>x</script>"],
  ["event attribute", '<p onclick="x()">a</p>'],
  ["external url", '<a href="https://example.com">a</a>'],
  ["slash before an event attribute", "<svg/onload=alert(1)>"],
  ["slash before an attribute on an allowed element", "<p/onclick=alert(1)>a</p>"],
  ["unquoted attribute", "<div class=a onclick=alert(1)>a</div>"],
  ["style attribute", '<div style="background:url(x)">a</div>'],
  ["javascript link", '<a href="javascript:alert(1)">a</a>'],
  ["image element", '<img src="x" alt="a">'],
  ["comment", "<!-- x --><p>a</p>"],
  ["stray angle bracket", "<p>a</p><"],
];
for (const [name, mockup] of unsafeMockups)
  test(`mockup_rejects_${name.replaceAll(" ", "_")}`, () => {
    const result = generate(round([question({ mockup })]));
    expect(result.code).toBe(1);
    expect(result.err).toContain("question layout: mockup must be static HTML");
    expect(result.html).toBe("");
  });

test("mockup_accepts_the_words_script_and_onclick_as_plain_text_and_a_relative_link", () => {
  const mockup = '<p>onclick and script are words here</p><a href="#top">top</a>';
  const result = generate(round([question({ mockup })]));
  expect(result.code, result.err).toBe(0);
});

test("ids_with_digits_dots_and_colons_are_accepted_so_carried_forward_ids_never_break", () => {
  const result = generate(
    round([question({ id: "1.a:b", choices: [{ id: "2", label: "A", consequence: "x" }] })]),
  );
  expect(result.code, result.err).toBe(0);
});
