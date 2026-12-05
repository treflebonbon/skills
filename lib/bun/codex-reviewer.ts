// Start a read-only reviewer Codex with access to its linked worktree metadata.
import { readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { findCLI } from "./cli-path.ts";
import { MANAGED_PERMISSION_PROFILE } from "./codex-permissions.ts";
import { object, strip } from "./coordination-json.ts";
import { gitEnvironment, InvalidContext, Repository } from "./git-context.ts";
import { rawArguments, writeExecFrame } from "./raw-exec-frame.ts";
import { asciiJSON } from "./strict-json.ts";
import { parse } from "./vendor/smol-toml/parse.js";

const BOUNDARY_OPTIONS = new Set([
  "--cd",
  "--sandbox",
  "--add-dir",
  "--profile",
  "--permission-profile",
  "--permissions-profile",
  "--worktree",
  "--yolo",
  "--approve-for-me",
  "--ignore-user-config",
  "--ignore-rules",
  "--remote",
  "--remote-auth-token-env",
  "--sandbox-state-json",
  "--sandbox-state-readable-root",
]);
// Other keys can start commands outside the sandbox (mcp_servers, notify) or replace it.
const ALLOWED_CONFIG_KEYS = new Set([
  "model",
  "model_reasoning_effort",
  "model_reasoning_summary",
  "model_verbosity",
]);

function validateArguments(args: string[]): void {
  for (let index = 0; index < args.length; index++) {
    const argument = args[index];
    if (argument === "--") return;
    if (argument.startsWith("-c") || argument.startsWith("--config")) {
      let value: string;
      if (argument === "-c" || argument === "--config") value = args[++index] ?? "";
      else if (argument.startsWith("-c")) value = argument.slice(2);
      else {
        // 旧 Python は「--configx」のような値なしを未捕捉例外で拒否していた。
        const equals = argument.indexOf("=");
        if (equals < 0) throw new InvalidContext(`only model config is allowed: ${argument}`);
        value = argument.slice(equals + 1);
      }
      const key = strip(value.split("=", 1)[0]);
      // A line break could smuggle a later TOML table past the key check.
      if (!ALLOWED_CONFIG_KEYS.has(key) || value.includes("\n") || value.includes("\r"))
        throw new InvalidContext(`only model config is allowed: ${value}`);
    } else if (
      BOUNDARY_OPTIONS.has(argument.split("=", 1)[0]) ||
      argument.startsWith("--dangerously-") ||
      ["-C", "-s", "-P", "-p"].some((prefix) => argument.startsWith(prefix))
    ) {
      throw new InvalidContext(`argument can replace the reviewer boundary: ${argument}`);
    }
  }
}

try {
  const profile = MANAGED_PERMISSION_PROFILE;
  const args = rawArguments();
  validateArguments(args);

  const repository = Repository.discover(process.cwd(), { linkedOnly: true });
  // 旧 Python の json.dumps と同じく非 ASCII を \uXXXX にする。
  const filesystemEntries = [repository.gitDir, repository.commonDir]
    .map((path) => `${asciiJSON(JSON.stringify(path))}="read"`)
    .join(",");
  const codex = findCLI("codex");
  if (!codex) throw new InvalidContext("Codex CLI is required");

  const codexHome = process.env.CODEX_HOME || join(homedir(), ".codex");
  let permissions: unknown;
  try {
    ({ permissions } = parse(readFileSync(join(codexHome, "config.toml"), "utf8"), {
      integersAsBigInt: true,
      useLegacyDate: false,
    }));
  } catch {
    throw new InvalidContext("cannot read the managed Codex permission configuration");
  }
  const managed = object(permissions) ? permissions[profile] : undefined;
  if (
    !object(managed) ||
    managed.extends !== ":workspace" ||
    !object(managed.filesystem) ||
    managed.filesystem[":root"] !== "deny"
  )
    throw new InvalidContext(`sync the strict managed ${profile} permission profile before launch`);

  writeExecFrame(
    [
      "codex",
      "-C",
      repository.root,
      "-c",
      `default_permissions="${profile}"`,
      "-c",
      `permissions.${profile}.filesystem={${filesystemEntries}}`,
      ...args,
    ],
    gitEnvironment(),
    { mode: "reviewer", executable: realpathSync.native(codex) },
  );
} catch (error) {
  console.error(`codex-reviewer: ${(error as Error).message}`);
  process.exitCode = 1;
}
