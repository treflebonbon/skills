import { readFileSync, writeSync } from "node:fs";
import { decodeSurrogateEscape } from "./devshell-environment.ts";

export function rawArguments(): string[] {
  // macOS には /proc がない。旧 Python の corpus に非 UTF-8 の argv はないので、Bun が解釈した argv を使う。
  if (process.platform === "darwin") return process.argv.slice(2);
  const argv = decodeSurrogateEscape(readFileSync("/proc/self/cmdline")).split("\0");
  argv.pop();
  return argv.slice(argv.length - (process.argv.length - 2));
}

export function encodeSurrogateEscape(value: string): Buffer {
  const parts: Buffer[] = [];
  let offset = 0;
  for (const match of value.matchAll(/[\udc80-\udcff]/gu)) {
    parts.push(
      Buffer.from(value.slice(offset, match.index)),
      Buffer.from([match[0].charCodeAt(0) - 0xdc00]),
    );
    offset = match.index + 1;
  }
  parts.push(Buffer.from(value.slice(offset)));
  return Buffer.concat(parts);
}

// reviewer mode execs the resolved executable as-is; search mode looks argv[0] up in PATH.
export function writeExecFrame(
  argv: string[],
  environment: NodeJS.ProcessEnv = process.env,
  {
    mode = "search",
    executable = argv[0],
  }: { mode?: "search" | "reviewer"; executable?: string } = {},
) {
  const removed = Object.keys(process.env).filter((name) => environment[name] === undefined);
  const changed = Object.entries(environment)
    .filter(([name, value]) => value !== undefined && value !== process.env[name])
    .map(([name, value]) => name + "=" + value);
  const fields = [
    "exec-proof-v1",
    mode,
    executable,
    String(argv.length),
    ...argv,
    String(removed.length),
    ...removed,
    String(changed.length),
    ...changed,
  ];
  if (!argv[0] || !executable || fields.some((field) => field.includes("\0")))
    throw new Error("invalid exec argument or environment");

  // Preserve Python's surrogateescaped bytes without changing valid UTF-8 arguments.
  const bytes = encodeSurrogateEscape(fields.join("\0") + "\0");
  for (let written = 0; written < bytes.length;)
    written += writeSync(1, bytes, written, bytes.length - written);
}
