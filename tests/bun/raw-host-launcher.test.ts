import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import corpus from "../fixtures/bun-process-lock-python.json";

const ROOT = resolve(import.meta.dir, "../..");
const PREPARE = join(ROOT, "bin/prepare-codex-launcher");
const LAUNCH = join(ROOT, "bin/codex-launcher");
const FIXTURES = join(ROOT, "tests/fixtures");
const PROBE = join(FIXTURES, "raw-host-launcher-probe.sh");
const PREPARE_TS = join(FIXTURES, "bun-exec-prepare.ts");
const HOST = process.env.RAW_HOST_LAUNCHER_CONTAINMENT;
const hasTools = process.platform === "linux" && !!Bun.which("cc") && existsSync("/usr/bin/perl");
// 実 host の containment を選ばない実行は skip になる。skip は成功の証拠ではない。
const PRODUCT = hasTools && (HOST === "namespace" || HOST === "cgroup");

type Env = Record<string, string>;
let base: string;
let env: Env;
let counter = 0;

beforeAll(() => {
  base = mkdtempSync(join(tmpdir(), "raw-host-launcher."));
});
afterAll(() => rmSync(base, { recursive: true, force: true }));

/** テストごとに空の作業 directory と XDG_CACHE_HOME を持つ環境を用意する。 */
function fresh() {
  const root = join(base, `case-${++counter}`);
  mkdirSync(root);
  env = { ...(process.env as Env), XDG_CACHE_HOME: join(root, "cache") };
  return root;
}

function command(entry: string, args: string[], environment: Env = env, cwd?: string) {
  const result = spawnSync(entry, args, {
    env: environment,
    encoding: "utf8",
    timeout: 40_000,
    cwd,
    maxBuffer: 1 << 30,
  });
  return {
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
    error: result.error,
  };
}

function prepare() {
  const result = command(PREPARE, []);
  expect(result.status, result.stderr).toBe(0);
  return result.stdout.trim();
}

function fakeBin(root: string, name: string, body: string): Env {
  const directory = join(root, "bin");
  mkdirSync(directory, { recursive: true });
  const entry = join(directory, name);
  writeFileSync(entry, body, { mode: 0o700 });
  chmodSync(entry, 0o700);
  return { ...env, PATH: `${directory}:${env.PATH}` };
}

/** 本物の Bun を包む偽 bun と、保持 process 用の observer を持つ環境。 */
function bunProbe(root: string): Env {
  const observer = compileObserver(root);
  return {
    ...fakeBin(root, "bun", `#!/bin/bash\nexec /bin/bash ${JSON.stringify(PROBE)} bun "$@"\n`),
    LAUNCHER_TEST_BUN: Bun.which("bun")!,
    LAUNCHER_TEST_OBSERVER: observer,
  };
}

function cc(source: string, output: string) {
  const result = spawnSync("cc", [join(FIXTURES, source), "-o", output], { encoding: "utf8" });
  expect(result.status, result.stderr).toBe(0);
  return output;
}

function compileObserver(root: string) {
  const output = join(root, "observer");
  return existsSync(output) ? output : cc("bun-process-observer.c", output);
}

function argMax() {
  const result = spawnSync("getconf", ["ARG_MAX"], { encoding: "utf8" });
  return Number(result.stdout.trim());
}

describe.skipIf(!hasTools)("raw host launcher", () => {
  test("test_missing_cache_then_explicit_preparation", () => {
    const root = fresh();
    const missing = command(LAUNCH, [join(root, "prepare.ts")]);
    expect(missing.status).toBe(1);
    expect(missing.stderr).toContain("prepare-codex-launcher");
    expect(existsSync(join(root, "cache"))).toBe(false);

    const prepared = command(PREPARE, []);
    expect(prepared.status, prepared.stderr).toBe(0);
    const artifact = prepared.stdout.trim();
    expect(artifact.startsWith(join(root, "cache") + "/")).toBe(true);
    expect(statSync(join(artifact, "launcher")).mode & 0o777).toBe(0o500);
    const repeated = command(PREPARE, []);
    expect(repeated.status, repeated.stderr).toBe(0);
    expect(repeated.stdout).toBe(prepared.stdout);
  });

  test("test_failed_compiler_and_concurrent_publication_protect_generations", async () => {
    const root = fresh();
    const failing = fakeBin(
      root,
      "cc",
      "#!/bin/sh\necho intentional-compiler-failure >&2\nexit 41\n",
    );
    const failed = command(PREPARE, [], failing);
    expect(failed.stderr).toContain("intentional-compiler-failure");
    expect(failed.status).toBe(1);
    const parent = join(root, "cache/treflebonbon-skills/raw-codex-launcher");
    expect(readdirSync(parent)).toEqual([]);

    const first = Bun.spawn([PREPARE], { env, stdout: "pipe", stderr: "pipe" });
    const second = command(PREPARE, []);
    const [stdout, stderr] = await Promise.all([
      new Response(first.stdout).text(),
      new Response(first.stderr).text(),
    ]);
    expect(await first.exited, stderr).toBe(0);
    expect(second.status, second.stderr).toBe(0);
    expect(stdout).toBe(second.stdout);
    const artifact = stdout.trim();
    expect(readdirSync(parent).map((name) => join(parent, name))).toEqual([artifact]);

    const binary = join(artifact, "launcher");
    chmodSync(binary, 0o700);
    expect(command(PREPARE, []).status).toBe(1);
    const mismatch = command(LAUNCH, ["unused.ts"]);
    expect(mismatch.status).toBe(1);
    expect(mismatch.stderr).toContain("prepare-codex-launcher");
    expect(statSync(binary).mode & 0o777).toBe(0o700);

    renameSync(artifact, `${artifact}.saved`);
    mkdirSync(artifact, { mode: 0o700 });
    const identity = statSync(artifact).ino;
    expect(command(PREPARE, []).status).toBe(1);
    expect(statSync(artifact).ino).toBe(identity);
    expect(readdirSync(artifact)).toEqual([]);
  });

  test("test_rejects_payload_and_symlink_ancestors", () => {
    const root = fresh();
    const inside = command(PREPARE, [], { ...env, XDG_CACHE_HOME: join(ROOT, "test-cache") });
    expect(inside.status).toBe(1);
    expect(inside.stderr).toContain("payload");
    expect(existsSync(join(ROOT, "test-cache"))).toBe(false);
    symlinkSync(root, join(root, "point"));
    const linked = command(PREPARE, [], { ...env, XDG_CACHE_HOME: join(root, "point/cache") });
    expect(linked.status).toBe(1);
    expect(linked.stderr).toContain("祖先 directory");
    expect(existsSync(join(root, "cache"))).toBe(false);
  });

  test.skipIf(HOST !== "refused")("test_refusal_starts_neither_bun_nor_target", () => {
    const root = fresh();
    prepare();
    const probe = fakeBin(root, "bun", "#!/bin/sh\necho verifier-started >&2\nexit 9\n");
    const result = command(LAUNCH, ["unused.ts"], probe);
    expect(result.status, result.stderr).toBe(69);
    expect(result.stderr).toContain("containment=refused reason=");
    expect(result.stderr).not.toContain("verifier-started");
    expect(result.stdout).toBe("");
  });
});

describe.skipIf(!PRODUCT)("raw host launcher on a selected real host", () => {
  test("test_verified_launcher_replaces_entry_and_reports_exec_failure", async () => {
    const root = fresh();
    const payload = join(root, "plugin");
    const files = [
      PREPARE,
      LAUNCH,
      join(ROOT, "lib/perl/RawCodexLauncher.pm"),
      ...[
        "run",
        "bunfig.toml",
        "tsconfig.json",
        "file-safety.ts",
        "verify-raw-codex-launcher.ts",
      ].map((name) => join(ROOT, "lib/bun", name)),
      join(FIXTURES, "bun-exec-pid-namespace.c"),
      join(FIXTURES, "bun-exec-launcher.c"),
    ];
    for (const original of files) {
      const destination = join(payload, relative(ROOT, original));
      mkdirSync(dirname(destination), { recursive: true });
      copyFileSync(original, destination);
      chmodSync(destination, statSync(original).mode);
    }
    const fingerprint = () => {
      const out: Record<string, string> = {};
      const walk = (directory: string) => {
        for (const name of readdirSync(directory, { withFileTypes: true })) {
          const path = join(directory, name.name);
          if (name.isDirectory()) walk(path);
          else if (name.isFile())
            out[relative(payload, path)] =
              `${statSync(path).mode}:${createHash("sha256").update(readFileSync(path)).digest("hex")}`;
        }
      };
      walk(payload);
      return out;
    };

    const before = fingerprint();
    const prepared = command(join(payload, "bin/prepare-codex-launcher"), [], {
      ...env,
      TMPDIR: payload,
    });
    expect(prepared.status, prepared.stderr).toBe(0);
    const environment = fakeBin(root, "cc", "#!/bin/sh\necho unexpected-compiler >&2\nexit 97\n");
    const launch = join(payload, "bin/codex-launcher");
    const script = join(root, "prepare.ts");
    writeFileSync(
      script,
      `const [target, ...args] = process.argv.slice(2);
process.stdout.write(["exec-proof-v1", "search", target, String(args.length + 1), target,
  ...args, "0", "0", ""].join("\\0"));
`,
    );
    const entry = Bun.spawn(
      [launch, script, "/bin/sh", "-c", 'printf "%s:%s" "$$" "$1"; exit 37', "--", "a b"],
      { env: environment, stdout: "pipe", stderr: "pipe" },
    );
    const [stdout, stderr] = await Promise.all([
      new Response(entry.stdout).text(),
      new Response(entry.stderr).text(),
    ]);
    expect(await entry.exited, stderr).toBe(37);
    expect(stdout).toBe(`${entry.pid}:a b`);
    expect(stderr).toContain(`containment=${HOST} reason=`);

    const failure = command(launch, [script, "/nonexistent/raw-launcher-test"], environment);
    expect(failure.status, failure.stderr).toBe(1);
    expect(failure.stderr).toContain("raw-codex-launcher: exec-error:ENOENT errno=2");
    expect(failure.stderr).toContain("target=/nonexistent/raw-launcher-test");
    expect(fingerprint()).toEqual(before);
  }, 60_000);

  test("test_closed_stdout_is_preserved_through_verification", () => {
    // Perl は欠けた標準 stream を開くため、C launcher を直接入口にする。
    // sealed memfd は Perl launcher と同じ RawCodexLauncher::sealed_memfd で作る。
    fresh();
    const artifact = prepare();
    const result = spawnSync(
      "perl",
      [
        "-I",
        join(ROOT, "lib/perl"),
        "-MRawCodexLauncher",
        "-e",
        `my @paths = @ARGV[0..2];
my $fh = RawCodexLauncher::sealed_memfd("launcher-context", join("\\0", @paths) . "\\0", 1);
exec "/bin/bash", "-c", 'exec 1>&-; exec "$@"', "--", "$ARGV[2]/launcher", fileno($fh), @ARGV[3..$#ARGV];`,
        join(ROOT, "lib/bun/run"),
        join(ROOT, "lib/bun/verify-raw-codex-launcher.ts"),
        artifact,
        PREPARE_TS,
        "search",
        "/bin/sh",
        "-c",
        "test ! -e /proc/self/fd/1 && exit 37; exit 91",
      ],
      { env, encoding: "utf8", timeout: 10_000 },
    );
    expect(result.status, result.stderr).toBe(37);
    expect(result.stdout).toBe("");
  });

  test("test_replacement_after_bun_verification_prevents_preparation", () => {
    const root = fresh();
    prepare();
    const environment = { ...bunProbe(root), LAUNCHER_TEST_REPLACE: "1" };
    const result = command(LAUNCH, [PREPARE_TS, "search", "/usr/bin/printf", "ran"], environment);
    expect(result.status, result.stderr).toBe(1);
    expect(result.stderr).toContain("検査中に cache が変わりました");
    expect(result.stdout).toBe("");
  });

  test("test_existing_corpus_on_real_pty", async () => {
    const root = fresh();
    prepare();
    const observer = compileObserver(root);
    const lock = join(root, "fd");
    for (const item of corpus.cases) {
      const configuration = item.command as string[];
      const expectation = item.expected as any;
      const args = [
        observer,
        "seed",
        lock,
        ...configuration.slice(3, 5),
        LAUNCH,
        PREPARE_TS,
        "search",
        observer,
        ...configuration.slice(7),
      ];
      let output = "";
      const decoder = new TextDecoder();
      const ended = Promise.withResolvers<void>();
      const child = Bun.spawn(args, {
        env: { ...env, PROCESS_PROOF_MARKER: "literal🙂" },
        timeout: 10_000,
        killSignal: "SIGKILL",
        terminal: {
          cols: 80,
          rows: 24,
          data(_terminal, bytes) {
            output += decoder.decode(bytes, { stream: true });
          },
          exit() {
            ended.resolve();
          },
        },
      });
      try {
        const status = await child.exited;
        await Promise.race([
          ended.promise,
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error(`PTY did not close: ${item.name}`)), 5_000),
          ),
        ]);
        expect(status, `${item.name}: ${output}`).toBe(expectation.exitCode);
        const [seed, target] = output
          .split(/\r?\n/)
          .filter((line) => line.startsWith("{"))
          .map((line) => JSON.parse(line));
        for (const key of ["pid", "ppid", "pgid", "sid", "foreground"])
          expect(target[key], `${item.name}.${key}`).toEqual(seed[key]);
        expect(target.tty).toEqual([1, 1, 1]);
        expect(target.usr1Blocked).toEqual(expectation.usr1Blocked);
        expect(target.fd9).toEqual(expectation.fdInherited ? seed.fd9 : null);
        expect(target.fds).toEqual(expectation.fdInherited ? [9] : []);
        expect(target.ignored).toEqual({ int: 0, pipe: 1, xfsz: 1 });
        expect(target.argv.slice(1)).toEqual(expectation.literalTail.slice(1));
        expect(target.marker).toEqual(expectation.marker);
      } finally {
        if (child.exitCode === null) child.kill("SIGKILL");
        child.terminal!.close();
      }
    }
  }, 120_000);

  test("test_existing_frame_and_target_arg_max_limits", () => {
    const root = fresh();
    prepare();
    const observer = compileObserver(root);
    const script = join(root, "prepare.ts");
    writeFileSync(
      script,
      `const [target, kind, size] = process.argv.slice(2);
const args = kind === "argv" ? Array(Number(size)).fill("x".repeat(1024)) : [];
const fields = ["exec-proof-v1", "reviewer", target, String(args.length + 1), "codex", ...args];
fields.push(...(kind === "argv" ? ["0", "0"] : ["1", "", "0"]));
if (kind === "frame") fields[6] = "x".repeat(Number(size) - Buffer.byteLength(fields.join("\\0") + "\\0"));
process.stdout.write(fields.join("\\0") + "\\0");
`,
    );
    let low = 0;
    let high = Math.floor(argMax() / 1024) + 1;
    while (low + 1 < high) {
      const middle = Math.floor((low + high) / 2);
      const result = command(observer, ["exec-limit", observer, String(middle)]);
      if (result.status === 37) low = middle;
      else {
        expect(result.stderr).toContain("errno=7");
        high = middle;
      }
    }
    for (const [size, expected] of [
      [low, 37],
      [high, 1],
    ] as const) {
      const result = command(LAUNCH, [script, observer, "argv", String(size)]);
      expect(result.status, result.stderr).toBe(expected);
      if (expected === 1) expect(result.stderr).toContain("exec-error:E2BIG errno=7");
    }
    for (const [size, expected] of [
      [16 * 1024 * 1024 - 1, 37],
      [16 * 1024 * 1024, 1],
    ] as const) {
      const result = command(LAUNCH, [script, observer, "frame", String(size)]);
      expect(result.status, result.stderr).toBe(expected);
      if (expected === 1) expect(result.stderr).toContain("preparation failed");
    }
  }, 120_000);

  test("test_existing_wrapper_arg_max_input", () => {
    const root = fresh();
    prepare();
    const observer = compileObserver(root);
    const baseline = cc("bun-exec-launcher.c", join(root, "baseline"));
    const old = [
      join(FIXTURES, "bun-exec-entry.sh"),
      join(ROOT, "lib/bun/run"),
      PREPARE_TS,
      baseline,
    ];
    const current = [LAUNCH, PREPARE_TS];

    const accepted = (entry: string[], count: number, tail: number) => {
      const result = spawnSync(
        entry[0]!,
        [
          ...entry.slice(1),
          "reviewer",
          observer,
          "--",
          ...Array(count).fill("x".repeat(1024)),
          "y".repeat(tail),
        ],
        { env, stdio: ["ignore", "ignore", "pipe"], encoding: "utf8", timeout: 30_000 },
      );
      if ((result.error as NodeJS.ErrnoException | undefined)?.code === "E2BIG") return false;
      if (result.error) throw result.error;
      if (result.status === 37) return true;
      expect(result.stderr).toMatch(/Argument list too long|exec-error:E2BIG|preparation failed/);
      return false;
    };

    let low = 0;
    let high = Math.floor(argMax() / 1024) + 1;
    expect(accepted(old, low, 0)).toBe(true);
    while (low + 1 < high) {
      const middle = Math.floor((low + high) / 2);
      if (accepted(old, middle, 0)) low = middle;
      else high = middle;
    }
    let tail = 0;
    let tooLong = 2048;
    while (tail + 1 < tooLong) {
      const middle = Math.floor((tail + tooLong) / 2);
      if (accepted(old, low, middle)) tail = middle;
      else tooLong = middle;
    }
    expect(accepted(current, low, tail), `old entry accepted ${low} chunks and ${tail} bytes`).toBe(
      true,
    );
  }, 180_000);

  test("test_interruption_finishes_detached_descendants_before_target", async () => {
    const root = fresh();
    prepare();
    const script = join(root, "prepare.ts");
    writeFileSync(
      script,
      `const [probe, phase] = process.argv.slice(2);
process.stdout.write(["exec-proof-v1", "search", "/usr/bin/printf", "2", "printf", "ran", "0", "0", ""].join("\\0"));
if (phase === "prepare") await Bun.spawn(["/bin/bash", probe, "hold", process.env.LAUNCHER_TEST_STALL!]).exited;
`,
    );
    const watcher = cc("bun-process-pidfds.c", join(root, "pidfds"));
    let maximum = 0;
    for (const phase of ["verify", "prepare"] as const) {
      for (const disposition of ["blocked", "ignored", "no-response"]) {
        for (const received of ["SIGTERM", "SIGKILL"] as const) {
          const label = `${phase}-${disposition}-${received}`;
          const ready = join(root, label);
          const environment = {
            ...(phase === "verify"
              ? bunProbe(root)
              : { ...env, LAUNCHER_TEST_OBSERVER: compileObserver(root) }),
            LAUNCHER_TEST_STALL: disposition,
            LAUNCHER_TEST_READY: ready,
          };
          const entry = Bun.spawn([LAUNCH, script, PROBE, phase], {
            env: environment,
            stdout: "pipe",
            stderr: "pipe",
          });
          const stdoutText = new Response(entry.stdout).text();
          const stderrText = new Response(entry.stderr).text();
          let pins: ReturnType<typeof pin> | undefined;
          try {
            // 保持 process が disposition を設定し終えた後に pid を書く。
            const expectedCount = disposition === "no-response" ? 1 : 2;
            // 報告された pid は launcher の PID namespace 内の値なので、host の pid は
            // 固有の LAUNCHER_TEST_READY を環境に持つ保持 process から /proc で探す。
            // 報告後の exec 前は comm が違うので、期待数が揃うまで探し直す。
            let pids: number[] = [];
            for (let i = 0; i < 1000 && pids.length < expectedCount; i++) {
              await Bun.sleep(10);
              pids = holders(ready);
            }
            expect(pids.length, `${label}: holder did not report`).toBe(expectedCount);
            pins = pin(watcher, pids);
            await pins.ready;
            const started = performance.now();
            entry.kill(received);
            let remaining = pids.length;
            while (remaining) {
              expect(
                performance.now() - started,
                `${label}: preparation or descendant remained alive`,
              ).toBeLessThan(5_000);
              remaining = pids.length - (await pins.terminated()).length;
              if (remaining) await Bun.sleep(5);
            }
            const elapsed = performance.now() - started;
            expect(elapsed).toBeLessThanOrEqual(5_000);
            maximum = Math.max(maximum, elapsed);
            await entry.exited;
            expect(entry.signalCode, `${label}: ${await stderrText}`).toBe(received);
            expect(await stdoutText).toBe("");
            expect(entry.exitCode).toBeNull();
          } finally {
            if (entry.exitCode === null && entry.signalCode === null) entry.kill("SIGKILL");
            await pins?.close();
          }
        }
      }
    }
    console.log(`${HOST}: 12 signal cases, maximum observed ${maximum.toFixed(3)} ms`);
  }, 180_000);
});

/** 固有の ready path を環境に持つ保持 process（observer と sleep）の host pid。 */
function holders(ready: string): number[] {
  const marker = Buffer.from(`LAUNCHER_TEST_READY=${ready}\0`);
  const found: number[] = [];
  for (const name of readdirSync("/proc")) {
    if (!/^\d+$/.test(name)) continue;
    try {
      if (!["observer", "sleep"].includes(readFileSync(`/proc/${name}/comm`, "utf8").trim()))
        continue;
      if (readFileSync(`/proc/${name}/environ`).includes(marker)) found.push(Number(name));
    } catch {}
  }
  return found;
}

/** 所有を確認した pid だけを pidfd で固定する既存の観測器。終了済みの pid を返す。 */
function pin(watcher: string, pids: number[]) {
  const child = Bun.spawn([watcher, ...pids.map(String)], {
    stdin: "pipe",
    stdout: "pipe",
    stderr: "inherit",
  });
  const reader = child.stdout.getReader();
  const decoder = new TextDecoder();
  let buffered = "";
  const line = async () => {
    while (!buffered.includes("\n")) {
      const { done, value } = await reader.read();
      if (done) throw new Error("pidfd observer が応答前に終了しました");
      buffered += decoder.decode(value);
    }
    const index = buffered.indexOf("\n");
    const text = buffered.slice(0, index);
    buffered = buffered.slice(index + 1);
    return text;
  };
  return {
    ready: line().then((text) => expect(text).toBe("ready")),
    async terminated(): Promise<number[]> {
      child.stdin.write("?");
      child.stdin.flush();
      return JSON.parse(await line());
    },
    async close() {
      child.stdin.write("K");
      child.stdin.end();
      expect(await child.exited).toBe(0);
    },
  };
}
