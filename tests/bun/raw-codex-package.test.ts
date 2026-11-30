import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "../..");

function sandbox(): { base: string; repository: string; env: Record<string, string> } {
  const base = mkdtempSync(join(tmpdir(), "raw-codex-package-"));
  const repository = join(base, "repo");
  mkdirSync(repository);
  spawnSync("git", ["init", "-q", "-b", "main", repository], { stdio: "ignore" });
  const env = {
    ...(process.env as Record<string, string>),
    HOME: join(base, "home"),
    XDG_STATE_HOME: join(base, "state"),
  };
  return { base, repository, env };
}

function snapshot(dir: string): Map<string, string> {
  const files = new Map<string, string>();
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    const path = join(entry.parentPath, entry.name);
    if (statSync(path).isFile()) files.set(path.slice(dir.length), readFileSync(path, "latin1"));
  }
  return files;
}

test("test_dev_shell_status_uses_packaged_git_context_without_dotfiles", () => {
  const { base, repository, env } = sandbox();
  try {
    const payload = join(base, "installed-plugin");
    mkdirSync(join(payload, "bin"), { recursive: true });
    cpSync(join(root, "bin/devshell-env"), join(payload, "bin/devshell-env"));
    cpSync(join(root, "bin/codex-worktree"), join(payload, "bin/codex-worktree"));
    cpSync(join(root, "lib/bun"), join(payload, "lib/bun"), { recursive: true });
    const before = snapshot(payload);
    const result = spawnSync(join(payload, "bin/devshell-env"), ["status", repository], {
      encoding: "utf8",
      env,
    });
    expect(snapshot(payload)).toEqual(before);
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain("untrusted");
    expect(result.stdout).toContain("no flake");
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test("test_raw_entry_rejects_permission_bypass_before_project_evaluation", () => {
  const { base, repository, env } = sandbox();
  try {
    const result = spawnSync(
      join(root, "bin/devshell-env"),
      ["codex", "--dangerously-bypass-approvals-and-sandbox"],
      { cwd: repository, encoding: "utf8", env },
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("runtime boundary");
    expect(existsSync(join(base, "state/devshell-env/sessions"))).toBe(false);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
