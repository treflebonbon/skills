import { expect, test } from "bun:test";
import { resolve } from "node:path";

const { checkBun, checkMatrix } = await import(
  resolve(import.meta.dir, "../product-guide-browser-checks.mjs")
);

test("必須の Chromium 検査を別の成功で置き換えられない", () => {
  expect(() => checkBun(["diagrams.ok", "layout.ok", "extra.ok"])).not.toThrow();
  expect(() => checkBun(["diagrams.ok", "extra.ok"])).toThrow("layout.ok");
  expect(() => checkBun(["layout.ok", "extra.ok"])).toThrow("diagrams.ok");
});

const guide = ["held", "gap", "width", "sequence", "process", "grouped"];
const pages = [
  ...guide.map((name) => "public/" + name),
  "internal/process",
  ...guide.map((name) => "document/" + name),
  ...["single", "previous", "commands", "mixed", "shared", "multiStage"].map(
    (name) => "studio/" + name,
  ),
];
function matrix(engines: string[], widths: number[]) {
  return engines.flatMap((engine) =>
    pages.flatMap((page) => widths.map((width) => [engine, page, width].join("/"))),
  );
}
test("通常検査と全件検査で各形式の完了数を集計する", () => {
  expect(checkMatrix(false, matrix(["chromium"], [320, 1280]))).toContain(
    "chromium public 12/12 internal 2/2 document 12/12 studio 12/12",
  );
  expect(
    checkMatrix(true, matrix(["chromium", "firefox", "webkit"], [320, 375, 768, 1280, 1440])),
  ).toContain("webkit public 30/30 internal 5/5 document 30/30 studio 30/30");
});

test("合計285件でも幅の重複、ブラウザや例の欠落を見逃さない", () => {
  const widths = [320, 375, 768, 1280, 1440];
  const rows = matrix(["chromium", "firefox", "webkit"], widths);
  expect(() =>
    checkMatrix(
      true,
      rows.filter((key) => !key.includes("/internal/")),
    ),
  ).toThrow(/未実行 15.*chromium\/internal\/process\/320/);
  rows[1] = rows[0];
  expect(() => checkMatrix(true, rows)).toThrow(
    /重複 1.*chromium\/public\/held\/320.*未実行 1.*chromium\/public\/held\/375/s,
  );
  expect(() => checkMatrix(true, matrix(["chromium", "firefox", "firefox"], widths))).toThrow(
    /未実行 95.*webkit/,
  );
  rows[1] = "chromium/public/unknown/375";
  expect(() => checkMatrix(true, rows)).toThrow(/予定外 1.*unknown.*未実行 1.*held/s);
});

test("表示失敗の幅は未実行に含めず、元の例外を残す", () => {
  const error = new Error("ページ幅超過");
  const run = () => checkMatrix(false, [], "chromium/public/held/320", error);
  expect(run).toThrow(/失敗 1 .*chromium\/public\/held\/320.*未実行 37/);
  expect(run).toThrow(expect.objectContaining({ cause: error }));
});
