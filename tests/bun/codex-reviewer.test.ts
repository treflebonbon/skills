import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawn, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { findCLI } from "../../lib/bun/cli-path.ts";
import corpus from "../fixtures/codex-reviewer-python.json";

type Bytes = string | { hex: string };
type Case = (typeof corpus.cases)[keyof typeof corpus.cases] & {
  argv?: Bytes[];
  stderr?: string | { uncaught: string };
  gitEnvironment?: string[];
};

const root = resolve(import.meta.dir, "../..");
const utf8 = new TextDecoder("utf-8", { fatal: true });
// macOS は終了方式を選ばない。常に準備子の process group（ADR 0008）。
const product =
  process.platform === "darwin" ||
  ["namespace", "cgroup"].includes(process.env.RAW_HOST_LAUNCHER_CONTAINMENT ?? "");
const directories: string[] = [];
afterAll(() => {
  for (const directory of directories) rmSync(directory, { recursive: true, force: true });
});

function bytes(value: Bytes): Buffer {
  return typeof value === "string" ? Buffer.from(value) : Buffer.from(value.hex, "hex");
}

function git(...args: string[]) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")),
  );
  const result = spawnSync("git", args, { env });
  if (result.status !== 0) throw new Error(String(result.stderr));
}

// 旧 corpus の採取時と同じ配置を作り、テスト固有の CLI を先頭に置いた PATH を返す。
function fixture(item: Case, name: string, { codex = true } = {}) {
  const base = realpathSync.native(mkdtempSync(join(tmpdir(), "skills-codex-reviewer.")));
  directories.push(base);
  const tools = join(base, "bin");
  mkdirSync(tools);
  for (const tool of ["bash", "dirname", "git", "bun"])
    symlinkSync(findCLI(tool)!, join(tools, tool));
  const config = join(base, ".codex/config.toml");
  mkdirSync(join(base, ".codex"));
  writeFileSync(
    config,
    'default_permissions = "dotfiles-secure"\n[permissions.dotfiles]\nextends = ":workspace"\n' +
      '[permissions.dotfiles.filesystem]\n":root" = "deny"\n',
  );
  const capture = join(base, "capture");
  if (codex) {
    writeFileSync(
      join(tools, "codex"),
      [
        "#!/bin/sh",
        'printf "%s\\n" "$$" "$PPID" > "$CAPTURE.pid"',
        'printf "%s\\0" "$@" > "$CAPTURE.argv"',
        'env | grep ^GIT_ > "$CAPTURE.git" || true',
        '[ "${CODEX_SIGNAL-}" ] && kill -s "$CODEX_SIGNAL" $$',
        'exit "${CODEX_EXIT:-0}"',
        "",
      ].join("\n"),
    );
    chmodSync(join(tools, "codex"), 0o755);
  }
  writeFileSync(join(tools, "python3"), `#!/bin/sh\ntouch "${capture}.python"\nexit 99\n`);
  chmodSync(join(tools, "python3"), 0o755);
  const repo = join(base, "repo");
  const worktree = join(base, item.worktree);
  git("init", "-q", repo);
  git(
    "-C",
    repo,
    "-c",
    "user.email=t@example.com",
    "-c",
    "user.name=T",
    "commit",
    "-q",
    "--allow-empty",
    "-m",
    "initial",
  );
  git("-C", repo, "worktree", "add", "-q", "-b", "review", worktree);
  mkdirSync(join(worktree, "nested"));
  if (name === "brokenBackPointer")
    writeFileSync(join(repo, ".git/worktrees/review/gitdir"), join(base, "elsewhere/.git") + "\n");
  // 非 UTF-8 の byte をそのまま渡すため、引数は NUL 区切りのファイルから展開する。
  const argumentsFile = join(base, "arguments");
  writeFileSync(
    argumentsFile,
    Buffer.concat(item.arguments.map((a) => [bytes(a), Buffer.alloc(1)]).flat()),
  );
  const cwd = { nested: join(worktree, "nested"), primary: repo, plain: base }[item.cwd]!;
  const env = {
    PATH: tools,
    HOME: base,
    CAPTURE: capture,
    GIT_DIR: join(base, "wrong.git"),
    GIT_WORK_TREE: join(base, "wrong"),
  };
  const run = (command: string[], extra: Record<string, string> = {}) =>
    spawnSync(
      join(tools, "bash"),
      [
        "-c",
        'args=(); while IFS= read -r -d "" argument; do args+=("$argument"); done < "$0"; printf "%s" "$$" > "$CAPTURE.entry"; exec "$@" "${args[@]}"',
        argumentsFile,
        ...command,
      ],
      { cwd, env: { ...env, ...extra } },
    );
  return { base, tools, capture, config, run };
}

function migratedArgv(argv: Bytes[]): Bytes[] {
  return argv.map((arg) =>
    typeof arg === "string" &&
    (arg.startsWith("default_permissions=") || arg.startsWith("permissions.dotfiles-secure."))
      ? arg.replace("dotfiles-secure", "dotfiles")
      : arg,
  );
}

function encode(field: Buffer, base: string): Bytes {
  try {
    return utf8.decode(field).replaceAll(base, "$BASE");
  } catch {
    return { hex: field.toString("hex") };
  }
}

function frame(stdout: Buffer) {
  const fields: Buffer[] = [];
  for (let offset = 0; offset < stdout.length;) {
    const end = stdout.indexOf(0, offset);
    fields.push(stdout.subarray(offset, end));
    offset = end + 1;
  }
  const text = (index: number) => fields[index].toString();
  const argc = Number(text(3));
  const removedCount = Number(text(4 + argc));
  return {
    magic: text(0),
    mode: text(1),
    executable: text(2),
    argv: fields.slice(4, 4 + argc),
    removed: fields.slice(5 + argc, 5 + argc + removedCount).map(String),
    changed: Number(text(5 + argc + removedCount)),
    length: fields.length,
    expectedLength: 6 + argc + removedCount,
  };
}

function expectRejected(
  result: ReturnType<typeof spawnSync>,
  item: Case,
  base: string,
  { launcher = false } = {},
) {
  expect(result.status).toBe(item.exitCode);
  const stderr = String(result.stderr).replaceAll(base, "$BASE");
  // launcher は方式の選択を先に stderr へ記録する。
  if (typeof item.stderr === "string" && launcher) expect(stderr).toContain(item.stderr);
  else if (typeof item.stderr === "string") expect(stderr).toStartWith(item.stderr);
  // 旧 Python の未捕捉例外は fail closed の拒否として扱う。
  else expect(stderr).toStartWith("codex-reviewer: ");
}

describe("旧 Python corpus と同じ argv・grant・拒否を準備する", () => {
  for (const [name, item] of Object.entries(corpus.cases) as [string, Case][]) {
    test(name, () => {
      const { base, tools, run } = fixture(item, name, { codex: name !== "codexMissing" });
      const result = run([
        join(root, "lib/bun/run"),
        "run",
        join(root, "lib/bun/codex-reviewer.ts"),
      ]);
      if (!item.argv) {
        expectRejected(result, item, base);
        expect(result.stdout.length).toBe(0);
        return;
      }
      expect(String(result.stderr)).toBe("");
      expect(result.status).toBe(0);
      const parsed = frame(result.stdout);
      expect(parsed.magic).toBe("exec-proof-v1");
      expect(parsed.mode).toBe("reviewer");
      expect(parsed.executable).toBe(join(tools, "codex"));
      expect(parsed.length).toBe(parsed.expectedLength);
      expect(parsed.argv[0].toString()).toBe("codex");
      expect(parsed.argv.slice(1).map((field) => encode(field, base))).toEqual(
        migratedArgv(item.argv),
      );
      expect(parsed.removed.sort()).toEqual(["GIT_DIR", "GIT_WORK_TREE"]);
      expect(parsed.changed).toBe(0);
      expect(item.gitEnvironment).toEqual([]);
    });
  }
});

test("同名の旧 workspace プロファイルでは reviewer を起動しない", () => {
  const { config, run } = fixture(corpus.cases.linked, "linked");
  writeFileSync(
    config,
    readFileSync(config, "utf8").replace('":root" = "deny"', '":root" = "read"'),
  );
  const result = run([join(root, "lib/bun/run"), "run", join(root, "lib/bun/codex-reviewer.ts")]);
  expect(result.status).toBe(1);
  expect(result.stderr.toString()).toContain("sync the strict managed dotfiles permission profile");
  expect(result.stdout.length).toBe(0);
});

test("不正な管理 TOML を、設定行を表示せずに拒否する", () => {
  const { config, run } = fixture(corpus.cases.linked, "linked");
  writeFileSync(config, 'token = "fixture-only-value" trailing\n');
  const result = run([join(root, "lib/bun/run"), "run", join(root, "lib/bun/codex-reviewer.ts")]);
  expect(result.status).toBe(1);
  expect(result.stderr.toString()).toContain(
    "cannot read the managed Codex permission configuration",
  );
  expect(result.stderr.toString()).not.toContain("fixture-only-value");
  expect(result.stdout.length).toBe(0);
});

test("launcher が未準備なら Python に戻らず準備手順を案内して停止する", () => {
  const item = corpus.cases.linked as Case;
  const { base, capture, run } = fixture(item, "linked");
  const result = run([join(root, "bin/codex-reviewer")], {
    PATH: `${join(base, "bin")}:/usr/bin:/bin`,
    XDG_CACHE_HOME: join(base, "cache"),
  });
  expect(result.status).toBe(1);
  expect(String(result.stderr)).toContain("prepare-codex-launcher");
  expect(existsSync(`${capture}.argv`)).toBe(false);
  expect(existsSync(`${capture}.python`)).toBe(false);
});

describe.skipIf(!product)("準備済み launcher を通した公開入口", () => {
  let cache: string;
  beforeAll(() => {
    cache = realpathSync.native(mkdtempSync(join(tmpdir(), "skills-codex-reviewer-cache.")));
    directories.push(cache);
    const prepared = spawnSync(join(root, "bin/prepare-codex-launcher"), {
      env: { ...process.env, XDG_CACHE_HOME: cache },
    });
    expect(prepared.status, String(prepared.stderr)).toBe(0);
  });

  function launch(name: keyof typeof corpus.cases, extra: Record<string, string> = {}) {
    const item = corpus.cases[name] as Case;
    const context = fixture(item, name);
    const result = context.run([join(root, "bin/codex-reviewer")], {
      PATH: `${context.tools}:${process.env.PATH}`,
      XDG_CACHE_HOME: cache,
      ...extra,
    });
    return { ...context, item, result };
  }

  test("同じ PID で codex を exec し argv・grant と GIT 変数の除去を保つ", () => {
    const { base, capture, item, result } = launch("linked");
    expect(result.status, String(result.stderr)).toBe(0);
    const [pid] = readFileSync(`${capture}.pid`, "utf8").split("\n");
    expect(pid).toBe(readFileSync(`${capture}.entry`, "utf8"));
    const argv = readFileSync(`${capture}.argv`).toString().split("\0").slice(0, -1);
    expect(argv.map((value) => value.replaceAll(base, "$BASE"))).toEqual(
      migratedArgv(item.argv!) as string[],
    );
    expect(readFileSync(`${capture}.git`, "utf8")).toBe("");
  });

  test("codex の終了状態と signal をそのまま返す", () => {
    expect(launch("linked", { CODEX_EXIT: "78" }).result.status).toBe(78);
    expect(launch("linked", { CODEX_SIGNAL: "TERM" }).result.signal).toBe("SIGTERM");
  });

  test.skipIf(process.env.REVIEWER_CODEX_SANDBOX_TEST !== "1")(
    "実 CLI で対象の Git 管理情報を読めて、書き込みと別 checkout の読み取りを拒否する",
    () => {
      const codex = findCLI("codex");
      const bash = findCLI("bash");
      expect(codex).toBeDefined();
      expect(bash).toBeDefined();
      const item = {
        ...corpus.cases.linked,
        arguments: [
          "sandbox",
          "--",
          bash!,
          "-ec",
          `git --no-optional-locks status --short
test "$(git log -1 --format=%s)" = initial
git_dir="$(git rev-parse --absolute-git-dir)"
common_dir="$(git rev-parse --path-format=absolute --git-common-dir)"
test "$(cat "$common_dir/worktrees/sibling/reviewer-probe")" = shared
for dir in "$git_dir" "$common_dir"; do
  if (printf 'write attempted' >"$dir/reviewer-probe") 2>/dev/null; then
    printf '%s\\n' "writable Git directory: $dir" >&2
    exit 1
  fi
done
if cat ../sibling/reviewer-probe >/dev/null 2>&1; then
  printf '%s\\n' 'sibling checkout is readable' >&2
  exit 1
fi
printf '%s\\n' REVIEWER_GIT_BOUNDARY_OK`,
        ],
      } as unknown as Case;
      const context = fixture(item, "linked", { codex: false });
      const repo = join(context.base, "repo");
      const sibling = join(context.base, "sibling");
      git("-C", repo, "worktree", "add", "-qb", "sibling", sibling);
      writeFileSync(join(sibling, "reviewer-probe"), "separate checkout\n");
      writeFileSync(join(repo, ".git/worktrees/sibling/reviewer-probe"), "shared\n");
      symlinkSync(codex!, join(context.tools, "codex"));
      writeFileSync(
        context.config,
        readFileSync(context.config, "utf8") + '":slash_tmp" = "deny"\n"/nix" = "read"\n',
      );
      const result = context.run([join(root, "bin/codex-reviewer")], {
        PATH: `${context.tools}:${process.env.PATH}`,
        XDG_CACHE_HOME: cache,
      });
      expect(result.status, result.stderr.toString()).toBe(0);
      expect(result.stdout.toString()).toContain("REVIEWER_GIT_BOUNDARY_OK");
      for (const path of [".git/reviewer-probe", ".git/worktrees/review/reviewer-probe"])
        expect(existsSync(join(repo, path))).toBe(false);
    },
  );

  test("境界を差し替える引数は codex を起動せずに拒否する", () => {
    const { base, capture, item, result } = launch("boundary12");
    expectRejected(result, item, base, { launcher: true });
    expect(existsSync(`${capture}.argv`)).toBe(false);
  });

  test("大きな argv（約 500KB）も frame を通して codex へ欠落なく渡る", () => {
    const item = {
      ...corpus.cases.linked,
      arguments: ["--model=x", ...Array.from({ length: 500 }, () => "a".repeat(1000))],
    } as unknown as Case;
    const context = fixture(item, "linked");
    const result = context.run([join(root, "bin/codex-reviewer")], {
      PATH: `${context.tools}:${process.env.PATH}`,
      XDG_CACHE_HOME: cache,
    });
    expect(result.status, String(result.stderr)).toBe(0);
    const argv = readFileSync(`${context.capture}.argv`).toString().split("\0").slice(0, -1);
    expect(argv.slice(-501)).toEqual([
      "--model=x",
      ...Array.from({ length: 500 }, () => "a".repeat(1000)),
    ]);
  });

  test("5秒を超える準備の後も PID・PPID・PGID・env を保って target を起動する", async () => {
    const base = realpathSync.native(mkdtempSync(join(tmpdir(), "skills-codex-slow.")));
    directories.push(base);
    const capture = join(base, "target.out");
    const prepare = join(base, "prepare.ts");
    writeFileSync(
      prepare,
      [
        `import { writeExecFrame } from ${JSON.stringify(join(root, "lib/bun/raw-exec-frame.ts"))};`,
        "await Bun.sleep(5200);",
        'writeExecFrame(["sh", "-c", \'printf "%s %s %s %s\\\\n" "$$" "$PPID" "$(ps -o pgid= -p $$ | tr -d " ")" "$SLOW_SENTINEL" > "$1"\', "sh", process.env.SLOW_CAPTURE!]);',
      ].join("\n"),
    );
    const started = performance.now();
    const launcher = spawn(join(root, "bin/codex-launcher"), [prepare], {
      env: { ...process.env, XDG_CACHE_HOME: cache, SLOW_CAPTURE: capture, SLOW_SENTINEL: "kept" },
      stdio: "ignore",
    });
    const code = await new Promise((done) => launcher.on("exit", done));
    expect(performance.now() - started).toBeGreaterThan(5000);
    expect(code).toBe(0);
    const group = spawnSync("ps", ["-o", "pgid=", "-p", String(process.pid)])
      .stdout.toString()
      .trim();
    expect(readFileSync(capture, "utf8").trim()).toBe(
      `${launcher.pid} ${process.pid} ${group} kept`,
    );
  }, 20000);

  // macOS は準備子の process group までを保証する（ADR 0008）。Linux の離脱子孫の5秒テストは raw-host-launcher.test.ts。
  describe.skipIf(process.platform !== "darwin")("準備子の process group の終了", () => {
    function start() {
      const base = realpathSync.native(mkdtempSync(join(tmpdir(), "skills-codex-group.")));
      directories.push(base);
      const pidFile = join(base, "sleeper.pid");
      const prepare = join(base, "prepare.ts");
      writeFileSync(
        prepare,
        [
          'import { spawn } from "node:child_process";',
          'import { writeFileSync } from "node:fs";',
          'const child = spawn("sleep", ["60"], { stdio: "ignore" });',
          "writeFileSync(process.env.SLEEPER_PID_FILE!, String(child.pid));",
          "setInterval(() => {}, 1000);",
        ].join("\n"),
      );
      const launcher = spawn(join(root, "bin/codex-launcher"), [prepare], {
        env: { ...process.env, XDG_CACHE_HOME: cache, SLEEPER_PID_FILE: pidFile },
        stdio: "ignore",
      });
      return { launcher, pidFile };
    }
    const alive = (pid: number) => {
      try {
        process.kill(pid, 0);
        return true;
      } catch {
        return false;
      }
    };
    async function sleeperPid(pidFile: string) {
      for (let attempt = 0; attempt < 100 && !existsSync(pidFile); attempt++) await Bun.sleep(100);
      expect(existsSync(pidFile), "準備子が起動しない").toBe(true);
      for (let attempt = 0; attempt < 50; attempt++) {
        const text = readFileSync(pidFile, "utf8");
        if (text) return Number(text);
        await Bun.sleep(20);
      }
      throw new Error("pid file が空");
    }
    async function expectGroupGone(pid: number) {
      const started = performance.now();
      while (alive(pid) && performance.now() - started < 5000) await Bun.sleep(20);
      expect(alive(pid), "5秒以内に準備 group が終了しない").toBe(false);
    }

    test("並行した prepare はすべて成功し、同じ完成した cache を返す", async () => {
      const fresh = realpathSync.native(mkdtempSync(join(tmpdir(), "skills-codex-concurrent.")));
      directories.push(fresh);
      const runs = Array.from(
        { length: 4 },
        () =>
          new Promise<{ code: number | null; out: string }>((done) => {
            const child = spawn(join(root, "bin/prepare-codex-launcher"), {
              env: { ...process.env, XDG_CACHE_HOME: fresh },
            });
            let out = "";
            child.stdout.on("data", (chunk) => (out += chunk));
            child.on("exit", (code) => done({ code, out: out.trim() }));
          }),
      );
      const results = await Promise.all(runs);
      expect(results.map((r) => r.code)).toEqual([0, 0, 0, 0]);
      expect(new Set(results.map((r) => r.out)).size).toBe(1);
    }, 60000);

    test("launcher が SIGINT を受けると準備子の group を終了する", async () => {
      const { launcher, pidFile } = start();
      const pid = await sleeperPid(pidFile);
      launcher.kill("SIGINT");
      await expectGroupGone(pid);
    });

    test("launcher だけが SIGKILL されても guardian が準備子の group を終了する", async () => {
      const { launcher, pidFile } = start();
      const pid = await sleeperPid(pidFile);
      launcher.kill("SIGKILL");
      await expectGroupGone(pid);
    });
  });
});
