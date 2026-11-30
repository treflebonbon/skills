import { closeSync, writeSync } from "node:fs";

const [mode, observer, lock] = process.argv.slice(2);
if (!observer || !lock) throw new Error("raw launcher proof requires an observer");

const argv = [observer, "target", lock, "quoted argument"];
const frame = [
  "exec-proof-v1",
  "search",
  observer,
  String(argv.length),
  ...argv,
  "0",
  "0",
  "",
].join("\0");
writeSync(1, frame);
if (mode === "hold") {
  Bun.spawn([observer, "descendant"], { stdout: "ignore" });
  closeSync(1);
  setInterval(() => {}, 1_000);
}
