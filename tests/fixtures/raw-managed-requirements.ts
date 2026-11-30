// 隔離内で /etc/codex/requirements.toml が managed profile だけを持ち、host の path を含まないことを確かめる。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname } from "node:path";

const hostPaths = process.argv.slice(2);
const raw = readFileSync("/etc/codex/requirements.toml", "utf8");
const requirements = Bun.TOML.parse(raw) as any;
const git = (...args: string[]) =>
  Bun.spawnSync(["git", ...args])
    .stdout.toString()
    .trim();
const cwd = process.cwd();
assert.equal(requirements.default_permissions, "dotfiles-secure");
assert.deepEqual({ ...requirements.allowed_permission_profiles }, { "dotfiles-secure": true });
assert.deepEqual(Object.keys(requirements.permissions), ["dotfiles-secure"]);
const profile = requirements.permissions["dotfiles-secure"];
const filesystem = profile.filesystem;
assert.equal(profile.extends, ":workspace");
assert.deepEqual({ ...profile.workspace_roots }, {});
assert.equal(filesystem[":root"], "deny");
assert.equal(filesystem[":minimal"], "read");
assert.equal(filesystem[":slash_tmp"], "deny");
for (const [key, value] of [
  [".", "write"],
  [".env", "deny"],
  ["**/*.key", "deny"],
  ["**/credentials.json", "deny"],
] as const)
  assert.equal(filesystem[":workspace_roots"][key], value);
assert.equal(filesystem["/nix"], "read");
assert.equal(filesystem["/nix/store"], "read");
const workspace = filesystem[cwd];
assert.equal(workspace["."], "write");
assert.equal(workspace[".env"], "deny");
assert.equal(workspace["**/*.key"], "deny");
assert.equal(filesystem[cwd + "/private-note"], "deny");
assert.equal(filesystem[cwd + "/read-only-note"], "read");
const commonDir = git("rev-parse", "--path-format=absolute", "--git-common-dir");
const gitDir = git("rev-parse", "--absolute-git-dir");
assert.equal(filesystem[commonDir]["."], "write");
assert.equal(filesystem[commonDir]["profile-deny-fixture"], "deny");
assert.equal(filesystem[gitDir], "write");
assert.equal(filesystem["/tmp/codex"]["."], "write");
assert.equal(filesystem["/tmp/codex"]["**/.env"], "deny");
assert.equal(filesystem["/tmp/codex"]["**/*.key"], "deny");
assert.equal(profile.network.enabled, true);
assert.equal(profile.network.domains["registry.npmjs.org"], "allow");
assert.equal(profile.network.domains["**.github.com"], "allow");
assert.equal(profile.network.domains["denied.example"], "deny");
assert(!hostPaths.slice(0, -1).some((path) => raw.includes(path)), String(hostPaths));
assert(!hostPaths.some((path) => path in filesystem), String(hostPaths));
assert(
  !Object.keys(filesystem).some((key) => key.startsWith("~")),
  String(Object.keys(filesystem)),
);
assert(!(dirname(cwd) in filesystem));
