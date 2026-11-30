// raw-managed-profile.bats の host 側 fixture。subcommand ごとに 1 つの操作を行う。
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";

const [command, ...args] = process.argv.slice(2);

function put(path: string, contents: string) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, contents);
}

function* files(root: string): Generator<string> {
  for (const name of readdirSync(root).sort()) {
    const path = join(root, name);
    const stat = lstatSync(path);
    if (stat.isDirectory()) yield* files(path);
    else if (stat.isFile()) yield path;
  }
}

function digest(path: string) {
  const mode = (lstatSync(path).mode & 0o7777).toString(8);
  return `${mode}\t${createHash("sha256").update(readFileSync(path)).digest("hex")}`;
}

if (command === "profile") {
  const [base, config] = args as [string, string];
  const home = join(base, "home");
  const state = join(base, "state");
  const pin = join(home, ".config/nix-devshell/skills-plugin.json");
  const receipt = join(state, "treflebonbon-skills/plugin-sync/receipt.json");
  const checkout = join(home, ".cache/treflebonbon-skills/checkouts/revision-fixture");
  const source = join(home, ".cache/treflebonbon-skills/marketplaces/revision-fixture");
  const legacy = join(state, "treflebonbon-skills/legacy/revision-fixture");
  const commonDir = Bun.spawnSync([
    "git",
    "-C",
    join(base, "work"),
    "rev-parse",
    "--path-format=absolute",
    "--git-common-dir",
  ])
    .stdout.toString()
    .trim();
  put(join(home, ".gitconfig"), "[user]\nname = Fixture\n");
  put(pin, '{"revision":"fixture"}\n');
  put(receipt, '{"synced":true}\n');
  put(join(home, ".config/git/config"), "[safe]\ndirectory = fixture\n");
  put(join(home, ".config/gh/hosts.yml"), "fixture-only: true\n");
  for (const [directory, marker] of [
    [checkout, "checkout"],
    [source, "source"],
    [legacy, "legacy"],
  ] as const)
    put(join(directory, "fixture-marker.txt"), marker + "\n");
  put(join(home, ".local/bin/fixture-tool"), "host-only tool\n");
  const q = (value: string) => JSON.stringify(value);
  const work = join(base, "work");
  put(
    config,
    `model = "gpt-6-luna"
model_reasoning_effort = "xhigh"
model_provider = "isolated"
approval_policy = "on-request"
approvals_reviewer = "auto_review"
default_permissions = "dotfiles-secure"
web_search = "disabled"

[features]
network_proxy = true
shell_snapshot = false

[marketplaces.treflebonbon]
source_type = "local"
source = ${q(source)}

[permissions."dotfiles-secure"]
extends = ":workspace"

[permissions."dotfiles-secure".filesystem]
glob_scan_max_depth = 16
":root" = "deny"
":minimal" = "read"
":slash_tmp" = "deny"
"/nix" = "read"
"/nix/store" = "read"
"~/.gitconfig" = "read"
"~/.config/nix-devshell/skills-plugin.json" = "read"
${q(pin)} = "read"
${q(receipt)} = "read"
${q(checkout)} = "read"
${q(source)} = "read"
${q(legacy)} = "read"

[permissions."dotfiles-secure".filesystem.${q(commonDir)}]
"." = "write"
"profile-deny-fixture" = "deny"

[permissions."dotfiles-secure".filesystem.${q(work)}]
"." = "write"
".env" = "deny"
"**/*.key" = "deny"

[permissions."dotfiles-secure".filesystem."~/.local/bin"]
"." = "read"
".env" = "deny"
"*/**/.env" = "deny"

[permissions."dotfiles-secure".filesystem."~/.config/git"]
"." = "read"
".env" = "deny"
"*/**/.env" = "deny"

[permissions."dotfiles-secure".filesystem."~/.config/gh"]
"." = "read"
".env" = "deny"
"*/**/.env" = "deny"

[permissions."dotfiles-secure".filesystem.":workspace_roots"]
"." = "write"
".env" = "deny"
"*/**/.env" = "deny"
"**/*.key" = "deny"
"**/credentials.json" = "deny"

[permissions."dotfiles-secure".filesystem."/tmp/codex"]
"." = "write"
"**/.env" = "deny"
"**/*.key" = "deny"
"**/credentials.json" = "deny"

[permissions."dotfiles-secure".network]
enabled = true

[permissions."dotfiles-secure".network.domains]
"registry.npmjs.org" = "allow"
"**.github.com" = "allow"
"denied.example" = "deny"

`,
  );
} else if (command === "rule") {
  const [path, key, value] = args as [string, string, string];
  const contents = readFileSync(path, "utf8");
  const marker = '[permissions."dotfiles-secure".filesystem]\n';
  if (!contents.includes(marker)) throw new Error("filesystem table missing");
  writeFileSync(
    path,
    contents.replace(
      marker,
      () => marker + JSON.stringify(key) + " = " + JSON.stringify(value) + "\n",
    ),
  );
} else if (command === "write-grant") {
  const [path, grant] = args as [string, string];
  const contents = readFileSync(path, "utf8");
  const rule = JSON.stringify(grant) + ' = "read"';
  if (!contents.includes(rule)) throw new Error("grant missing");
  writeFileSync(
    path,
    contents.replace(rule, () => JSON.stringify(grant) + ' = "write"'),
  );
} else if (command === "drop-scratch") {
  const [path] = args as [string];
  const contents = readFileSync(path, "utf8");
  const start = '[permissions."dotfiles-secure".filesystem."/tmp/codex"]\n';
  const end = '\n[permissions."dotfiles-secure".network]\n';
  if (!contents.includes(start) || !contents.includes(end))
    throw new Error("scratch table missing");
  const [before, rest] = contents.split(start, 2) as [string, string];
  writeFileSync(path, before + end + rest.split(end, 2)[1]);
} else if (command === "host-state") {
  for (const root of args)
    for (const path of files(root)) console.log(`${relative(root, path)}\t${digest(path)}`);
} else if (command === "workspace-secrets") {
  const [root] = args as [string];
  for (const name of [".env", "ordinary-looking-name", "nested/.env", "nested/renamed"])
    console.log(`${name}\t${digest(join(root, name))}`);
} else {
  throw new Error("unknown command: " + command);
}
