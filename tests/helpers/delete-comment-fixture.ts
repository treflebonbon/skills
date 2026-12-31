import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "../..");
export const script = resolve(root, "skills/delete-comment/scripts/extract-comments.mjs");
export const fixtures = resolve(root, "skills/delete-comment/evals/files");

export function repository(files: Record<string, string>) {
  const directory = fs.mkdtempSync(join(tmpdir(), "delete-comment-"));
  for (const [path, content] of Object.entries(files)) {
    fs.mkdirSync(join(directory, path, ".."), { recursive: true });
    fs.writeFileSync(join(directory, path), content);
  }
  const git = (...args: string[]) => {
    const result = spawnSync(
      "git",
      ["-c", "user.name=t", "-c", "user.email=t@example.invalid", ...args],
      { cwd: directory, encoding: "utf8" },
    );
    expect(result.status, result.stderr).toBe(0);
    return result.stdout.trim();
  };
  git("init", "-q");
  git("add", "-A");
  git("commit", "-qm", "seed");
  return { directory, git };
}

export const run = (cwd: string, args: string[], env = process.env) =>
  spawnSync("node", [script, ...args], { cwd, encoding: "utf8", env });

export function report(cwd: string, ...args: string[]) {
  const result = run(cwd, args);
  expect(result.status, result.stderr).toBe(0);
  return JSON.parse(result.stdout);
}

export const fixture = (name: string, files: string[]) =>
  Object.fromEntries(
    files.map((file) => [
      `src/${file}`,
      fs.readFileSync(join(fixtures, name, "src", file), "utf8"),
    ]),
  );
