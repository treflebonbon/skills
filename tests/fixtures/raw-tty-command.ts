// 隔離内の with-env 呼出し元が、端末・継承 FD・signal 状態を保つことを観測する。
// supervisor は pty を割り当て、SIGUSR1 を block・SIGINT を ignore した状態で with-env を起動する。
// target は raw-tty-target.sh（同じ work に admit する）。
import { realpathSync, statSync } from "node:fs";
import { tmpdir } from "node:os";

if (realpathSync("/bin/bash") !== process.argv[2])
  throw new Error("/bin/bash is not the selected bash");
const inherited = tmpdir() + "/raw-tty-inherited-" + process.pid;
await Bun.write(inherited, "");
const decoder = new TextDecoder();
let output = "";
let wake = () => {};
const waitFor = async (text: string) => {
  while (!output.includes(text)) await new Promise<void>((resolve) => (wake = resolve));
};
const child = Bun.spawn(
  [
    "bash",
    "-c",
    // fd 9 を継承させ、env で signal 状態を作ってから with-env へ置換する
    'exec 9<"$1"; exec env --block-signal=SIGUSR1 --ignore-signal=SIGINT with-env --prepared -- bash "$2" 9 "literal argument" $\'byte-\\xff\'',
    "_",
    inherited,
    `${import.meta.dir}/raw-tty-target.sh`,
  ],
  {
    timeout: 15_000,
    killSignal: "SIGKILL",
    terminal: {
      cols: 80,
      rows: 24,
      data(_terminal, bytes) {
        output += decoder.decode(bytes, { stream: true });
        wake();
      },
    },
  },
);
try {
  // 観測行は改行で終わる。bytes が途中で分割されても、完全な行を受信してから解析する。
  while (!/^\{.*"prepared".*\r?\n/m.test(output)) await new Promise<void>((resolve) => (wake = resolve));
  const result = JSON.parse(output.split(/\r?\n/).find((line) => line.startsWith("{") && line.includes('"prepared"'))!);
  result.samePid = result.pid === child.pid;
  result.sameDescriptor = result.descriptor === statSync(inherited).ino;
  delete result.pid;
  delete result.descriptor;
  child.terminal!.write("terminal input\n");
  await waitFor("input received");
  result.input = true;
  child.kill("SIGUSR2");
  result.exit = await child.exited;
  const sorted = Object.fromEntries(Object.entries(result).sort(([a], [b]) => (a < b ? -1 : 1)));
  console.log("RAW_TTY " + JSON.stringify(sorted));
} finally {
  child.kill("SIGKILL");
  child.terminal!.close();
}
