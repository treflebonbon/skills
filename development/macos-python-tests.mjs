// macOS 15 だけが旧 Python の reviewer を使う（ADR 0007）。それ以外では Python を起動しない。
// #156 で旧 Python と専用テストを撤去したら、このファイルと npm script も撤去する。
import { spawnSync } from "node:child_process";

if (process.platform !== "darwin") {
  console.log("macOS 専用の Python テストは darwin 以外では実行しない");
  process.exit(0);
}
const result = spawnSync("python3", ["-B", "-m", "unittest", "discover", "-s", "tests/cli", "-v"], {
  stdio: "inherit",
});
process.exit(result.status ?? 1);
