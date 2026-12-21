import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  installPlaywright,
  configureNixPlaywright,
  checkBrowsers,
  nixBrowserEnv,
} from "../skills/product-guide/studio/scripts/playwright.mjs";
import { orderedExample } from "../skills/product-guide/studio/tests/fixture.mjs";
import { checkBun, checkMatrix } from "./product-guide-browser-checks.mjs";

const all = process.argv.includes("--all");
const engines = all ? ["chromium", "firefox", "webkit"] : ["chromium"];
const widths = all ? [320, 375, 768, 1280, 1440] : [320, 1280];
const dir = mkdtempSync(join(tmpdir(), "product-guide-browser-"));
const explicit =
  process.env.PRODUCT_GUIDE_PLAYWRIGHT_MODULE || process.env.STUDIO_PLAYWRIGHT_MODULE;
const nix = configureNixPlaywright(engines);
const modulePath = resolve(explicit || nix || (await installPlaywright(engines)));
const pw = await import(pathToFileURL(modulePath).href);
const launch = (engine) =>
  pw[engine].launch({
    env: nix ? nixBrowserEnv(dir) : undefined,
    // オフライン検査中に Firefox のシステムアドオンとメディアの更新を起動しない。
    firefoxUserPrefs:
      engine === "firefox"
        ? {
            "media.gmp-manager.updateEnabled": false,
            "extensions.systemAddon.update.enabled": false,
          }
        : undefined,
    executablePath: engine === "chromium" ? undefined : pw[engine].executablePath(),
  });
if (all) await checkBrowsers(engines, launch);

const studio = "skills/product-guide/studio";
const commit = "0123456789abcdef0123456789abcdef01234567";
const caption = "この図は申請と結果の返却を示します。";
const send = { text: "申請を送る。", actor: "申請者" };
const reply = { text: "結果を返す。", actor: "承認者" };
const w = "WWWWWWWWWWWW",
  m = "MMMMMMMMMMMM";
const verified = (text) => ({ text, evidence: ["E1"] });
const group = ["請求書の受け付けと経理担当者による内容の確認", w.repeat(3)];
const flows = {
  grouped: [
    { text: "申請する。", group },
    { text: "結果を返す。", group },
  ],
  held: [verified("「申請する」を押す。"), { text: "承認者へ通知される。", evidence: ["E3"] }],
  gap: [{ text: "原票を受け取る。", actor: "担当者", evidence: ["E3"] }, send, reply],
  width: [
    { text: w.repeat(2) + "を選びます。", actor: w },
    { text: m.repeat(2) + "を適用します。", actor: m },
  ],
  sequence: [
    { text: send.text, from: w, to: m + "担当" },
    { text: reply.text, from: m + "担当 ", to: "　" + w },
  ],
  process: [
    { ...send, input: w.repeat(2), output: "申請書" },
    { ...reply, input: "申請書", output: m.repeat(2) },
  ],
};
function guide(name, steps) {
  const feature = {
    name: "請求書の申請",
    availability: "available",
    purpose: "請求書を経理へ提出する。",
    flow: steps.map((step) => ({ evidence: ["E1"], ...step })),
    flowCaption: name === "gap" ? "この図は原票の受領から結果の返却までを示します。" : caption,
  };
  const model = {
    title: "請求書申請ガイド",
    summary: "経理担当者が請求書を申請する手順です。",
    writingRules: "2",
    overview: ["請求書の申請の手順がわかります。"],
    target: { commit, confirmedOn: "2026-11-13" },
    scope: { investigated: [feature.name], notInvestigated: ["申請の取消"] },
    evidence: [
      {
        id: "E1",
        kind: "code-verified",
        commit,
        path: "src/invoice/submit.ts",
        symbol: "submitInvoice",
      },
      { id: "E2", kind: "approved-decision", note: "承認済み方針" },
      { id: "E3", kind: "unverified" },
    ],
    glossary: [
      { term: "返却", meaning: "結果を申請者に返すことです。" },
      { term: "列", meaning: "担当ごとの縦の区切りです。" },
    ],
    features: [feature],
  };
  if (name === "held") {
    feature.flowCaption = "この図は、申請から通知までの順序を示します。";
    feature.decisionCaption = "100万円を超えるときは上長へ承認を依頼します。";
    feature.decision = {
      start: "q1",
      nodes: [
        {
          id: "q1",
          question: verified("申請額は100万円以下ですか。"),
          options: [
            { label: "はい", next: "r1" },
            { label: "いいえ", next: "r2" },
          ],
        },
        { id: "r1", result: verified("そのまま申請します。") },
        { id: "r2", result: verified("上長へ承認を依頼します。") },
      ],
    };
    model.examples = [
      {
        id: "X1",
        feature: feature.name,
        title: "上限額を超えた",
        expected: "上長へ承認を依頼します。",
        evidence: ["E1"],
      },
    ];
    model.conflicts = [
      {
        feature: feature.name + " ",
        summary: "上限額の扱いが異なります。",
        code: verified("上限は100万円です。"),
        decision: { text: "上限は200万円とする方針です。", evidence: ["E2"] },
      },
    ];
  }
  if (name === "process") {
    feature.id = "CSV-001";
    feature.operations = ["CSV出力"];
    feature.conditions = [verified("CSV出力ボタンを押します。")];
    model.evidence[0].path = "src/CSV/export.ts";
    model.evidence[0].note = "原本の保存処理";
    model.glossary.push(
      { term: "CSV", meaning: "コンマ区切りの形式です。" },
      { term: "原本", meaning: "提出した書類です。" },
      { term: "2026", meaning: "年度" },
    );
    feature.exceptions = [verified("差し戻されたらCSVと原本を確認します。")];
  }
  if (name === "width") {
    feature.purpose = "利用者区分を確認してから、請求書を経理へ提出します。";
    model.glossary.push({
      term: "利用者区分",
      meaning: "この機能を利用できる人が持つ権限や所属する部署に応じて決める分類です。",
    });
    feature.decisionCaption = "この図は適用する設定を示します。";
    feature.decision = {
      start: "result",
      nodes: [{ id: "result", result: verified(w.repeat(2) + "を適用します。") }],
    };
  }
  return model;
}
const mixed = { multipleCommands: true, branch: true, multipleReads: true };
const scenarios = {
  single: {},
  previous: { branch: true, multipleReads: true },
  commands: { multipleCommands: true },
  mixed,
  shared: { multipleCommands: true, multipleReads: true },
  multiStage: mixed,
};
function studioModel(name, options) {
  const doc = orderedExample(options);
  const graph = doc.models.current;
  if (name === "shared") {
    graph.nodes = graph.nodes.filter((node) => !["withdrawn", "withdrawals"].includes(node.id));
    graph.edges = graph.edges.filter((edge) => edge.id !== "archive");
    graph.edges.find((edge) => edge.id === "cancel").target = "done";
  }
  if (name === "multiStage") {
    for (const node of graph.nodes)
      if (["withdraw", "withdrawn", "withdrawals"].includes(node.id)) node.data.eventStage = 2;
  }
  return doc;
}

const pages = [];
for (const [name, steps] of Object.entries(flows)) {
  const input = join(dir, name + ".json");
  writeFileSync(input, JSON.stringify(guide(name, steps)));
  const formats = ["public", "document"];
  if (name === "process") formats.push("internal");
  for (const format of formats) {
    const args = format === "document" ? ["--format", format] : ["--audience", format];
    const out = join(dir, name);
    execFileSync("lib/bun/run", [
      "run",
      "skills/product-guide/scripts/product-guide.ts",
      "generate",
      input,
      ...args,
      "--out",
      out,
    ]);
    pages.push({ name, format, html: join(out, commit + "-" + format, "index.html") });
  }
}
for (const [name, options] of Object.entries(scenarios)) {
  const input = join(dir, name + ".json");
  const html = join(dir, name + ".html");
  writeFileSync(input, JSON.stringify(studioModel(name, options)));
  execFileSync(process.execPath, [join(studio, "scripts/render.mjs"), input, html]);
  pages.push({ name, format: "studio", html });
}

// Playwright がブラウザ内で実行するため、この関数は外側の変数に依存させない。
function checkGuide(el, { name, caption, w, m, steps }) {
  const issues = [];
  const check = (ok, message) => {
    if (!ok) issues.push(message);
  };
  const overlaps = (a, b) =>
    a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  const svgs = [...el.querySelectorAll("svg")];
  check(
    svgs.every((svg) => svg.getBoundingClientRect().width > 0),
    "図が非表示",
  );
  const kinds = {
    grouped: ["流れ図"],
    held: ["流れ図", "判断図"],
    gap: ["スイムレーン図"],
    width: ["スイムレーン図", "判断図"],
    sequence: ["シーケンス図"],
    process: ["工程図"],
  };
  check(svgs.length === kinds[name].length, "図の件数");
  for (const [i, svg] of svgs.entries()) {
    const figure = svg.closest("figure");
    const heading = figure.previousElementSibling.innerText;
    check(
      heading === kinds[name][i] && svg.querySelector("title").textContent.endsWith(heading),
      "図種と見出し",
    );
    const expected =
      name === "held"
        ? ["1 件の手順", "必要な対応は確定していません"][i]
        : name === "gap"
          ? "列ごとに担当を分け"
          : name === "width" && i === 1
            ? "適用する設定"
            : caption;
    const description = figure.querySelector("figcaption");
    check(description.textContent.includes(expected), "図の説明");
    check(!description.querySelector(".def"), "図の説明に用語の定義が混入");
    for (const text of svg.querySelectorAll("text")) {
      const box = text.getBBox();
      const parent = text.parentElement;
      const bounds = parent === svg ? svg.viewBox.baseVal : parent.querySelector("rect").getBBox();
      check(
        box.x >= bounds.x - 0.2 &&
          box.y >= bounds.y - 0.2 &&
          box.x + box.width <= bounds.x + bounds.width + 0.2 &&
          box.y + box.height <= bounds.y + bounds.height + 0.2,
        "枠外 " + text.textContent,
      );
      if (parent.matches(".group")) {
        const view = svg.viewBox.baseVal;
        check(box.x + box.width <= view.x + view.width + 0.2, "区分名が図の右端で欠けます");
        for (const rect of svg.querySelectorAll("g rect"))
          if (rect.parentElement !== parent && rect.getBBox().y > bounds.y)
            check(!overlaps(box, rect.getBBox()), "区分名と内側の枠の重なり");
      }
      if (parent === svg)
        for (const node of svg.querySelectorAll("g.node rect"))
          check(!overlaps(box, node.getBBox()), "矢印ラベルとノードの重なり");
    }
  }
  if (name === "held") {
    check(
      !/上長へ|通知まで|通知される|そのまま申請/.test(el.textContent),
      "保留中の内容が残っている",
    );
  } else {
    if (name === "width")
      check(svgs[1].textContent.includes(w.repeat(2) + "を適用します。"), "判断結果");
    const items = [...el.querySelectorAll("ol > li")];
    check(items.length === 2 && items[0].parentElement.start === 1, "手順の採番");
    const nodes = [...svgs[0].querySelectorAll(".node")];
    if (name === "grouped") {
      const labels = [...svgs[0].querySelectorAll(".group")].map((g) => g.textContent);
      check(
        labels.length === steps[0].group.length &&
          steps[0].group.every((label) => labels.includes(label)),
        "業務区分名の欠落",
      );
    }
    check(nodes.length === items.length, "本文と図の手順数");
    for (const [i, item] of items.entries()) {
      const { text, input, output } = steps[i];
      check(item.textContent.includes(text), "本文の手順 " + text);
      if (input) {
        for (const label of ["入力：" + input, "出力：" + output])
          check(
            item.textContent.includes(label) && nodes[i]?.textContent.includes(label),
            "工程の受け渡し " + label,
          );
      }
      check(
        nodes[i]?.textContent.startsWith(i + 1 + ". ") && nodes[i].textContent.includes(text),
        "本文と図の手順 " + text,
      );
    }
    if (name === "gap")
      check(
        !el.textContent.includes("原票") && el.innerText.includes("確認できていない手順"),
        "未確認手順",
      );
    if (name === "width" || name === "sequence") {
      const headers = [...el.querySelectorAll("svg g:not(.node)")].filter((g) =>
        g.querySelector('text[font-weight="600"]'),
      );
      check(
        headers.length === 2 &&
          headers[0].textContent === w &&
          headers[1].textContent === (name === "width" ? m : m + "担当"),
        "担当者名",
      );
      check(
        !overlaps(headers[0].getBoundingClientRect(), headers[1].getBoundingClientRect()),
        "担当者名の重なり",
      );
    }
  }
  return issues;
}

async function checkStudio(page, panel, name) {
  const { multipleCommands, branch, multipleReads } = scenarios[name];
  const ops = panel.locator(".event-stage");
  assert.equal(await ops.count(), multipleCommands ? 2 : 1);
  assert.equal(await panel.locator("section").count(), name === "multiStage" ? 2 : 1);
  assert.equal(await panel.getByText("共有 · done").count(), name === "shared" ? 2 : 0);
  if (multipleCommands && name !== "multiStage") {
    const events = name === "shared" ? 1 : branch ? 3 : 2;
    assert.ok((await panel.locator("h3").innerText()).includes("2操作・" + events + "イベント"));
  }
  const issues = await panel.evaluate((el) => {
    const buttons = [...el.querySelectorAll("button")];
    const boxes = buttons.map((b) => b.getBoundingClientRect());
    return {
      overflow: el.scrollWidth > el.clientWidth,
      clipped: buttons.filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.innerText),
      overlap: boxes.some((a, i) =>
        boxes
          .slice(i + 1)
          .some(
            (b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom,
          ),
      ),
    };
  });
  assert.deepEqual(issues, { overflow: false, clipped: [], overlap: false });
  const target = page.getByLabel("レビュー対象", { exact: true });
  const check = async (button, id) => {
    await button.click();
    assert.equal(await target.inputValue(), id);
  };
  for (const [i, id] of (multipleCommands ? ["start", "withdraw"] : ["start"]).entries()) {
    const op = ops.nth(i);
    const buttons = op.getByRole("button");
    assert.equal(await op.locator(".event-branch").count(), i === 0 && branch ? 2 : 1);
    const shared = i === 0 || name === "shared";
    await check(buttons.first(), "node:" + id);
    await check(buttons.nth(1), i === 0 ? "edge:acceptance" : "edge:cancel");
    await check(buttons.nth(2), shared ? "node:done" : "node:withdrawn");
    await check(buttons.nth(4), shared ? "node:read" : "node:withdrawals");
  }
  const first = ops.first().getByRole("button");
  await first.nth(1).press("Enter");
  assert.equal(await target.inputValue(), "edge:acceptance");
  if (multipleReads) await check(first.nth(6), "node:totals");
}

const bun = spawnSync(
  "lib/bun/run",
  ["test", "./tests/bun/product-guide.test.ts", "-t", "ブラウザ"],
  {
    env: {
      ...process.env,
      PRODUCT_GUIDE_PLAYWRIGHT_MODULE: modulePath,
      PRODUCT_GUIDE_BROWSER_RESULTS: dir,
    },
    encoding: "utf8",
  },
);
if (bun.error) throw bun.error;
const output = bun.stdout + bun.stderr;
console.log(output);
assert.equal(bun.status, 0);
checkBun(readdirSync(dir));

const completed = [];
let current;
try {
  for (const engine of engines) {
    current = engine + "/起動";
    const browser = await launch(engine);
    console.log(engine, browser.version());
    try {
      for (const { name, format, html } of pages) {
        current = [engine, format, name, "読込"].join("/");
        const page = await browser.newPage({ locale: "ja-JP" });
        page.setDefaultTimeout(8000);
        const errors = [];
        page.on("pageerror", (e) => errors.push(e.message));
        page.on("request", (r) => {
          if (/^https?:/.test(r.url())) errors.push(r.url());
        });
        await page.goto(pathToFileURL(html).href);
        await page.context().setOffline(true);
        const panel = page
          .locator("details.business-diagram")
          .filter({ hasText: "イベントモデリング" });
        if (format === "studio") await panel.locator("summary").click();
        for (const width of widths) {
          current = [engine, format, name, width].join("/");
          await page.setViewportSize({ width, height: 930 });
          await page.evaluate(async () => {
            await document.fonts.ready;
          });
          assert.ok(
            await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
            "ページ幅超過",
          );
          if (format !== "studio") {
            const notice = page.locator("#conflict-notice");
            assert.equal(await notice.count(), name === "held" ? 1 : 0);
            if (name === "held") {
              assert.ok(await notice.isVisible());
              assert.ok((await notice.innerText()).includes("食い違いが 1 件あります"));
              assert.equal(await notice.locator("a").getAttribute("href"), "#conflicts");
              assert.ok(await page.locator("#conflicts").isVisible());
            }
          }
          if (format === "document" && name === "width") {
            const table = page.locator("#feature-table");
            assert.equal(await table.locator("th .def").count(), 0);
            assert.ok(await table.locator('td[data-label="機能概要"] .def').isVisible());
          }
          if (name === "process") {
            assert.ok(
              (await page.locator("header .muted").innerText()).includes("確認日 2026-11-13"),
            );
            if (format === "document")
              assert.equal(await page.locator('td[data-label="機能 ID"]').textContent(), "CSV-001");
            const operations = page.locator("#feature-1 h4").filter({ hasText: "画面上の表記" });
            assert.equal(await operations.locator("+ ul > li").textContent(), "CSV出力");
            const body = await page.locator("#feature-1").innerText();
            assert.ok(body.includes("CSV出力ボタンを押します。"));
            assert.ok(body.includes("CSV（コンマ区切りの形式です。）と原本（提出した書類です。）"));
          }
          if (format === "internal") {
            const feature = page.locator("#feature-1");
            assert.equal(await feature.locator("details .def").count(), 0);
            const evidence = feature.locator("details").first();
            await evidence.locator("summary").click();
            const source = await evidence.innerText();
            assert.ok(source.includes("src/CSV/export.ts") && source.includes("原本の保存処理"));
            await evidence.locator("summary").click();
          }
          if (format === "studio") await checkStudio(page, panel, name);
          else
            assert.deepEqual(
              await page.locator("#feature-1").evaluate(checkGuide, {
                name,
                caption,
                w,
                m,
                steps: flows[name].filter((step) => !step.evidence?.includes("E3")),
              }),
              [],
            );
          assert.deepEqual(errors, []);
          completed.push(current);
        }
        current = [engine, format, name, "終了"].join("/");
        await page.close();
      }
    } finally {
      await browser.close();
    }
  }
} catch (cause) {
  checkMatrix(all, completed, current, cause);
}
console.log(checkMatrix(all, completed));
const count = completed.length;
assert.equal(count, all ? 285 : 38);
console.log("ブラウザ検査 " + count + " 通り成功");
