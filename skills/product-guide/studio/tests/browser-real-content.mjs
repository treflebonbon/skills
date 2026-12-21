// Run with Node. Same environment requirements as tests/browser.mjs
// (STUDIO_PLAYWRIGHT_MODULE / STUDIO_CHROMIUM). Verifies the layer-selector
// UI's architecture -> function-flow -> business-flow drilldown against a
// model built by actually running #334's generateArchitecture and #335's
// evidence-grounded function-flow procedure (tests/fixtures/real-content.mjs),
// not the deliberately fictional tests/fixture.mjs used elsewhere.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { buildRealContentDocument } from "./fixtures/real-content.mjs";

// Progress lines name the last step reached, so a hung run in CI shows where it stopped.
const step = (name) => console.log(`[${new Date().toISOString()}] step: ${name}`);
// A re-render between focus() and the key press can drop the key (CI run 48727379631: the rule
// panel never opened, 15 s timeout). Selecting is idempotent (setFocus), so press again until the
// expected effect shows, within a bound.
const pressUntil = async (locator, key, effect, timeout = 15_000) => {
  const deadline = Date.now() + timeout;
  for (;;) {
    await locator.press(key);
    try {
      await effect(2_000);
      return;
    } catch (error) {
      if (Date.now() > deadline) throw error;
    }
  }
};

const { join } = path;

const { chromium } = await import(
  process.env.STUDIO_PLAYWRIGHT_MODULE || "playwright"
);
step("playwright loaded");
const dir = await mkdtemp(join(tmpdir(), "domain-studio-real-content-"));
const { document: doc } = await buildRealContentDocument();
step("real content document built");
const tsModuleId = doc.models.proposed.nodes.find(
  (n) => n.data.kind === "MODULE" && n.data.label.endsWith(".ts.fixture")
).id;

const input = join(dir, "model.json");
const output = join(dir, "studio.html");
await writeFile(input, JSON.stringify(doc));
execFileSync(
  process.execPath,
  [
    fileURLToPath(new URL("../scripts/render.mjs", import.meta.url)),
    input,
    output,
  ],
  { timeout: 60_000 }
);
step("studio rendered");
const browser = await chromium.launch({
  headless: true,
  ...(process.env.STUDIO_CHROMIUM
    ? { executablePath: process.env.STUDIO_CHROMIUM }
    : {}),
});
step("chromium launched");
try {
  const context = await browser.newContext({
    offline: true,
    viewport: { height: 1000, width: 1440 },
  });
  const errors = [];
  const remote = [];
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (/^https?:/u.test(r.url())) {
      remote.push(r.url());
    }
  });
  step("opening studio");
  await page.goto(pathToFileURL(output).href);
  step("studio opened, architecture layer");

  await page
    .getByRole("button", { exact: true, name: "アーキテクチャ" })
    .click();
  // Real generateArchitecture output actually renders on the canvas, and the
  // business-flow layer's node is hidden while on the architecture layer.
  await page.locator(`.react-flow__node[data-id="${tsModuleId}"]`).waitFor();
  assert.equal(
    await page.locator('.react-flow__node[data-id="checkout-flow"]').count(),
    0
  );
  const checkNarrowTable = async (table) => {
    await page.setViewportSize({ width: 320, height: 800 });
    const fits = await table.evaluate((el) =>
      document.documentElement.scrollWidth <= innerWidth &&
      el.getBoundingClientRect().right <= innerWidth &&
      [...el.querySelectorAll("td, button")].every((c) => c.scrollWidth <= c.clientWidth + 1)
    );
    assert.ok(fits);
    await page.setViewportSize({ width: 1440, height: 1000 });
  };
  step("構成差分");
  const target = page.getByLabel("レビュー対象", { exact: true });
  const dependency = doc.models.current.edges.find((e) => e.source === tsModuleId);
  const other = doc.models.current.nodes.find((n) => n.data.kind === "MODULE" && n.id !== tsModuleId);
  await page.getByText("構成差分（0件）", { exact: true }).waitFor();
  await page.getByRole("button", { name: "改善案", exact: true }).click();
  await target.selectOption(`edge:${dependency.id}`);
  const destination = page.getByLabel("接続先", { exact: true });
  await destination.selectOption(other.id);
  await page.getByText("構成差分（1件）", { exact: true }).click();
  const delta = page.getByRole("table", { name: "構成差分" });
  assert.equal(await delta.locator("tbody tr").count(), 1);
  assert.match(await delta.innerText(), /付け替え/u);
  await checkNarrowTable(delta);
  await page.getByLabel("種別フィルター").selectOption("MODULE");
  for (const [index, id] of [dependency.target, other.id].entries()) {
    await delta.getByRole("button").nth(index).press("Enter");
    assert.equal(await target.inputValue(), `edge:${dependency.id}`);
    assert.equal(await destination.inputValue(), id);
    assert.equal(await page.getByLabel("種別フィルター").inputValue(), "ALL");
    await page.locator(".canvas .react-flow__edge.selected").waitFor({ state: "attached" });
  }
  await page.getByRole("button", { name: "元に戻す" }).click();
  await page.getByText("構成差分（0件）", { exact: true }).waitFor();
  await page.getByRole("button", { name: "現状", exact: true }).click();
  await target.selectOption(`node:${tsModuleId}`);
  await page
    .getByRole("button", { exact: true, name: "ドリルダウン: 確定応答を返す" })
    .click();
  assert.equal(
    await page
      .getByRole("button", { exact: true, name: "関数フロー" })
      .getAttribute("aria-pressed"),
    "true"
  );
  assert.equal(
    await page.getByLabel("レビュー対象", { exact: true }).inputValue(),
    "node:ts-success-end"
  );
  await page.locator('.react-flow__node[data-id="ts-success-end"]').waitFor();
  assert.equal(
    await page.locator(`.react-flow__node[data-id="${tsModuleId}"]`).count(),
    0
  );

  await page
    .getByRole("button", { exact: true, name: "ドリルダウン: 注文を確定する" })
    .click();
  assert.equal(
    await page
      .getByRole("button", { exact: true, name: "業務フロー" })
      .getAttribute("aria-pressed"),
    "true"
  );
  assert.equal(
    await page.getByLabel("レビュー対象", { exact: true }).inputValue(),
    "node:checkout-flow"
  );
  await page.locator('.react-flow__node[data-id="checkout-flow"]').waitFor();

  step("function-flow layer");
  // Verification: a function-flow node leads to its business rule, whose
  // existing test and candidates are readable without a single extra click.
  await page.getByRole("button", { exact: true, name: "関数フロー" }).click();
  await page
    .getByLabel("レビュー対象", { exact: true })
    .selectOption("node:ts-recovery");
  // Inspector: evidence is folded by default, the origin is a text badge,
  // and the fold opens from the keyboard with the same content.
  step("inspector");
  const inspector = page.getByLabel("根拠と指摘", { exact: true });
  const fold = inspector.locator("details.evidence-fold").first();
  assert.equal(await fold.getAttribute("open"), null);
  assert.equal(await fold.locator("li").first().isVisible(), false);
  assert.ok(
    (await inspector.locator(".origin-badge").first().innerText()).length > 0
  );
  await fold.locator("summary").focus();
  await page.keyboard.press("Enter");
  assert.equal(await fold.locator("li").first().isVisible(), true);
  assert.match(await fold.locator("li").first().innerText(), /参照版/u);
  await page
    .getByRole("button", {
      exact: true,
      name: "検証を見る: 在庫切れの注文は代替入荷で確定する",
    })
    .click();
  assert.equal(
    await page
      .getByRole("button", { exact: true, name: "検証" })
      .getAttribute("aria-pressed"),
    "true"
  );
  const recovered = page.locator('[data-rule="rule-backorder"]');
  assert.equal(await recovered.getAttribute("open"), "");
  // Relation diagram: elements are linked and selectable from the keyboard.
  const diagram = page.getByLabel("検証の関係図", { exact: true });
  await diagram.locator(".react-flow__edge").first().waitFor({ state: "attached" });
  assert.ok((await diagram.locator(".react-flow__edge").count()) > 0);
  const nodeButtons = diagram.locator(".relation-node button");
  assert.ok((await nodeButtons.count()) >= 3);
  assert.ok(
    (await diagram.innerText()).includes("未分類") ||
      (await diagram.innerText()).includes("業務ルール")
  );
  await pressUntil(nodeButtons.nth(1), "Enter", (timeout) =>
    diagram.locator(".relation-node button.active").first().waitFor({ timeout })
  );
  assert.equal(await diagram.locator(".relation-node button.active").count(), 1);
  // Decision card: a candidate opens it from the keyboard; the answer is an ordinary comment.
  await diagram
    .locator(".relation-node button", {
      hasText: "検証候補: 支払い拒否のAlloyモデルを維持する",
    })
    .focus();
  await page.keyboard.press("Enter");
  const card = page.getByLabel("判断カード", { exact: true });
  const cardText = await card.innerText();
  for (const expected of [
    "検出したい誤り: ",
    "保証しないこと: 探索範囲より大きい",
    "守られなくなる範囲: 変化なし",
    "判断: 維持",
  ]) {
    assert.ok(cardText.includes(expected), expected);
  }
  const answer = page.getByLabel("検証への指摘", { exact: true });
  await answer.getByLabel("指摘を入力", { exact: false }).fill("カードへの回答");
  await answer.getByRole("button", { exact: true, name: "指摘を追加" }).click();
  assert.equal(await answer.locator(".comment").innerText(), "カードへの回答");
  assert.ok((await answer.innerText()).includes("指摘の対象: "));
  // Return the focus to the rule under review for the checks below. The panel opens after React
  // re-renders; the wait is bounded (an unbounded evaluate() once hung CI for 3 minutes).
  const recoveredHandle = await recovered.elementHandle();
  await pressUntil(
    diagram
      .locator(".relation-node button", {
        hasText: "業務ルール: 在庫切れの注文は代替入荷で確定する",
      })
      .first(),
    "Enter",
    (timeout) =>
      page.waitForFunction((el) => el.hasAttribute("open"), recoveredHandle, { timeout })
  );
  assert.equal(await recovered.getAttribute("open"), "");
  // Verification tab: rule evidence is folded; origin is a text badge.
  const ruleFold = recovered.locator(":scope > details.evidence-fold").first();
  assert.equal(await ruleFold.getAttribute("open"), null);
  assert.equal(await ruleFold.locator("li").first().isVisible(), false);
  assert.equal(
    await recovered.locator(".provenance .origin-badge").innerText(),
    "コードで確認"
  );
  const recoveredText = await recovered.innerText();
  for (const expected of [
    "在庫切れを代替入荷で確定するテスト",
    "検証の境界: 関数（コードで確認）",
    "検証結果: 読んだのみ",
    "判断: 維持",
  ]) {
    assert.ok(recoveredText.includes(expected), expected);
  }
  const declined = page.locator('[data-rule="rule-declined"]');
  await declined.locator(":scope > summary").click();
  const declinedText = await declined.innerText();
  assert.ok(
    declinedText.includes("検証の境界: ポート契約（AIの推測・構造は未確認）")
  );
  assert.ok(declinedText.includes("検証結果: 実行・合格"));
  assert.ok(declinedText.includes("npm test -- checkout"));
  // #105: representative examples, properties and the shrunk counterexample.
  for (const expected of [
    "代表例（1）",
    "支払いを拒否された注文は確定しない（現状 · 根拠付き）",
    "検証手法: プロパティベーステスト",
    "合意済みの性質（業務上の合意）: 支払いが拒否された注文は、明細や金額によらず確定しない",
    "事前条件: 在庫を予約できる、支払いが拒否される",
    "生成範囲: 明細: 1〜20件、各明細の数量: 1〜99、単価: 0〜100,000円",
    "観測する結果: 注文が確定済みになったかどうか",
    "未合意の性質（AIの推測）: 支払いの拒否理由が何であっても",
    "seed: 1729",
    "反例: 明細: [{ 数量: 1, 単価: 0 }], 支払い: 拒否",
  ]) {
    assert.ok(declinedText.includes(expected), expected);
  }
  assert.ok(
    recoveredText.includes(
      "在庫切れの注文を代替入荷で確定する（現状 · 根拠付き）"
    )
  );
  assert.ok(
    recoveredText.includes("未合意の性質（コードで確認）: 在庫切れの注文の確定応答は")
  );
  // A property's own evidence shows beside it, apart from the candidate's.
  const formula = recovered.locator(".record", {
    hasText: "実装の式を写した代替入荷の性質を保留する",
  });
  assert.equal(
    await formula.getByLabel("性質の根拠", { exact: true }).locator("li").count(),
    1
  );
  step("verification tab");
  const verificationText = await page
    .getByLabel("業務ルールと検証", { exact: true })
    .innerText();
  assert.equal(verificationText.split("合意済みの性質").length - 1, 1);

  // #106: candidates grouped by method, plans, declined methods, and the
  // planned scope kept apart from the scope a formal model actually explored.
  const alloyGroup = declined.getByLabel("検証手法: Alloy", { exact: true });
  const alloyText = await alloyGroup.innerText();
  assert.ok(alloyText.includes("支払い拒否のAlloyモデルを維持する"));
  assert.ok(alloyText.includes("計画時の探索範囲: 注文5件・明細6件・支払い5件まで"));
  assert.ok(!alloyText.includes("実際に探索した範囲"));
  assert.equal(
    await alloyGroup.locator(".limits").innerText(),
    "保証しないこと: 探索範囲より大きい注文・明細・支払いの組み合わせでの不在は保証しない"
  );
  const alloyTest = declined.locator(".record", {
    has: page.getByRole("heading", {
      exact: true,
      name: "既存テスト: 支払い拒否の注文が確定に至らないAlloyモデル",
    }),
  });
  const alloyTestText = await alloyTest.innerText();
  for (const expected of [
    "検証手法: Alloy",
    "検証結果: 形式モデルで反例なし",
    "実際に探索した範囲: 注文3件・明細4件・支払い3件まで",
  ]) {
    assert.ok(alloyTestText.includes(expected), expected);
  }
  assert.ok(!alloyTestText.includes("計画時の探索範囲"));
  assert.ok(
    (
      await declined
        .getByLabel("検証手法: ミューテーションテスト", { exact: true })
        .innerText()
    ).includes("対象の既存テスト: 支払い拒否を確定しないテスト")
  );
  const rejected = recovered.getByLabel("不採用の検証手法", { exact: true });
  const rejectedText = await rejected.innerText();
  for (const expected of [
    "代替入荷の確定にQuintは使わない",
    "判断: 不採用",
    "検証手法: Quint",
    "理由: 1回の予約失敗を回復する分岐で",
  ]) {
    assert.ok(rejectedText.includes(expected), expected);
  }
  assert.equal(
    await recovered.getByLabel("検証手法: Quint", { exact: true }).count(),
    0
  );
  await rejected
    .getByRole("button", { exact: true, name: "この検証候補に指摘" })
    .click();
  step("review comments");
  await page.getByLabel("指摘を入力").fill("予約の再試行があるならQuintを検討し直す");
  await page.getByRole("button", { exact: true, name: "指摘を追加" }).click();
  const confirmedRule = page.locator('[data-rule="rule-confirmed"]');
  step("既存テストの紐付けがない現行ルール");
  const gaps = page.getByRole("table", { name: /既存テストの紐付けがない現行ルール/u });
  assert.equal(await gaps.locator("tbody tr").count(), 1);
  await checkNarrowTable(gaps);
  const gapText = await gaps.innerText();
  assert.match(gapText, /ts-success-end/u);
  assert.match(gapText, /請求成功時だけ確定することを検証する/u);
  await gaps.getByRole("button").press("Enter");
  assert.equal(await confirmedRule.getAttribute("open"), "");
  assert.equal(await confirmedRule.locator(":scope > summary:focus").count(), 1);
  const mbtText = await confirmedRule
    .getByLabel("検証手法: モデルベーステスト", { exact: true })
    .innerText();
  for (const expected of [
    "計画の対象（AIの推測）: 注文の未確定・確定済み・失敗の状態",
    "モデルと実装の対応: ",
    "被覆目標: ",
    "保証しないこと: 決済代行の実際の応答時間",
  ]) {
    assert.ok(mbtText.includes(expected), expected);
  }
  assert.ok(
    (
      await confirmedRule.getByLabel("検証手法: Quint", { exact: true }).innerText()
    ).includes("保証しないこと: 実装の正しさの証明ではない")
  );
  const notice = page.locator('[data-rule="rule-backorder-notice"]');
  await notice.locator(":scope > summary").click();
  const noticeText = await notice
    .getByLabel("検証手法: ミューテーションテスト", { exact: true })
    .innerText();
  assert.ok(noticeText.includes("判断: 保留"));
  assert.ok(noticeText.includes("改善案の業務ルールで、検出を確かめる既存テストがまだない"));
  await confirmedRule.locator(":scope > summary").click();

  // The comment typed here must target the rule, not the node still selected
  // on the model tab.
  const confirmed = page.locator('[data-rule="rule-confirmed"]');
  await confirmed.locator(":scope > summary").click();
  await confirmed
    .getByRole("button", { exact: true, name: "この業務ルールに指摘" })
    .click();
  await page.getByLabel("指摘を入力").fill("確定済みへ移る条件に取消を含める");
  await page.getByRole("button", { exact: true, name: "指摘を追加" }).click();
  assert.ok(
    (await page.getByLabel("検証への指摘").innerText()).includes(
      "確定済みへ移る条件に取消を含める"
    )
  );
  await page
    .getByRole("button", { exact: true, name: "指摘・モデルをコピー" })
    .click();
  const exported = await page.getByLabel("AIへ渡すMarkdown").inputValue();
  const payload = JSON.parse(exported.slice(exported.indexOf("{"), exported.lastIndexOf("}") + 1));
  assert.deepEqual(payload.document.comments.at(-1).target, {
    id: "rule-confirmed",
    view: "verification",
  });
  assert.deepEqual(payload.document.comments.at(-2).target, {
    id: "decline-backorder-quint",
    view: "verification",
  });
  await page
    .getByRole("button", { exact: true, name: "verification.mdを保存" })
    .waitFor();

  step("final assertions");
  assert.deepEqual(errors, []);
  assert.deepEqual(remote, []);
  console.log(
    `PASS real-content drilldown (architecture -> function-flow -> business-flow); evidence: ${dir}`
  );
  step("closing browser");
} finally {
  await browser.close();
  step("browser closed");
}
