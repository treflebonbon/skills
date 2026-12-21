import assert from "node:assert/strict";

export function checkBun(files) {
  for (const file of ["layout.ok", "diagrams.ok"])
    assert.ok(files.includes(file), "必須の Chromium 検査が未完了です " + file);
}

// 生成や検査のループから独立して、欠けてはいけない組み合わせを定義する。
const guide = ["held", "gap", "width", "sequence", "process", "grouped"];
const examples = {
  public: guide,
  internal: ["process"],
  document: guide,
  studio: ["single", "previous", "commands", "mixed", "shared", "multiStage"],
};
export function checkMatrix(all, completed, failed = "", cause) {
  const engines = all ? ["chromium", "firefox", "webkit"] : ["chromium"];
  const widths = all ? [320, 375, 768, 1280, 1440] : [320, 1280];
  const remaining = new Set();
  const duplicates = [];
  for (const key of completed) {
    if (remaining.has(key)) duplicates.push(key);
    remaining.add(key);
  }
  const missing = [];
  const lines = [];
  for (const engine of engines) {
    const line = [engine];
    for (const [format, names] of Object.entries(examples)) {
      let passed = 0;
      for (const name of names)
        for (const width of widths) {
          const key = [engine, format, name, width].join("/");
          if (remaining.delete(key)) passed++;
          else if (key !== failed) missing.push(key);
        }
      line.push(format, passed + "/" + names.length * widths.length);
    }
    lines.push(line.join(" "));
  }
  const unexpected = [...remaining];
  const count = completed.length - duplicates.length - unexpected.length;
  const describe = (label, keys) =>
    label + " " + keys.length + (keys.length ? " (" + keys[0] + ")" : "");
  lines.push(
    [
      "成功 " + count,
      describe("失敗", failed ? [failed] : []),
      describe("重複", duplicates),
      describe("予定外", unexpected),
      describe("未実行", missing),
    ].join("  "),
  );
  const summary = lines.join("\n");
  if (failed || duplicates.length || unexpected.length || missing.length)
    throw new Error(summary, { cause });
  return summary;
}
