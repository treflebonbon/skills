import { dlopen, FFIType, read } from "bun:ffi";
import { readFileSync, writeSync } from "node:fs";
import { decodeSurrogateEscape } from "./devshell-environment.ts";

// macOS には /proc がないので、libSystem が持つ OS から渡された argv を byte のまま読む（非 UTF-8 を保つ）。
function darwinCommandLine(): Buffer {
  const { symbols } = dlopen("libSystem.B.dylib", {
    _NSGetArgc: { args: [], returns: FFIType.ptr },
    _NSGetArgv: { args: [], returns: FFIType.ptr },
  });
  const count = read.i32(symbols._NSGetArgc()!);
  const argv = read.ptr(symbols._NSGetArgv()!);
  const fields: Buffer[] = [];
  for (let index = 0; index < count; index++) {
    const string = read.ptr(argv!, index * 8);
    const bytes: number[] = [];
    for (let offset = 0; read.u8(string!, offset) !== 0; offset++)
      bytes.push(read.u8(string!, offset));
    fields.push(Buffer.from(bytes), Buffer.from([0]));
  }
  return Buffer.concat(fields);
}

export function rawArguments(): string[] {
  const argv = decodeSurrogateEscape(
    process.platform === "darwin" ? darwinCommandLine() : readFileSync("/proc/self/cmdline"),
  ).split("\0");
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
