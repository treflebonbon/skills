#!/usr/bin/env bats

bats_require_minimum_version 1.5.0
load ../helpers/raw-codex

setup() { PROJECT_ROOT="$(cd "$BATS_TEST_DIRNAME/../.." && pwd)"; }
teardown() { raw_cleanup; }

raw_profile_helper() { "$PROJECT_ROOT/lib/bun/run" run "$PROJECT_ROOT/tests/helpers/raw-managed-profile.ts" "$@"; }

raw_managed_profile() { raw_profile_helper profile "$RAW_BASE" "$RAW_BASE/home/.codex/config.toml"; }

raw_managed_profile_rule() { raw_profile_helper rule "$RAW_BASE/home/.codex/config.toml" "$1" "$2"; }

raw_profile_host_state() {
  raw_profile_helper host-state "$RAW_BASE/home" "$RAW_BASE/state/treflebonbon-skills"
}

raw_profile_workspace_secrets() { raw_profile_helper workspace-secrets "$RAW_BASE/work"; }

@test "home-relative public workspace grants project to an absolute raw path" {
  cd "$PROJECT_ROOT"
  run "$PROJECT_ROOT/lib/bun/run" run - "$BATS_TEST_TMPDIR" <<'TS'
import assert from "node:assert/strict";
import { join } from "node:path";
import { readManagedConfig, tomlDocument } from "./lib/bun/raw-admission-config.ts";
import { parse } from "./lib/bun/vendor/smol-toml/parse.js";

const home = join(process.argv[2], "host-home");
process.env.HOME = home;
const root = join(home, "projects/repo");
const commonDir = join(root, ".git");
const gitDir = join(commonDir, "worktrees/task");
const repo = { root, commonDir, gitDir };
const workspace = { ".": "write", ".env": "deny", "**/*.key": "deny" };
const filesystem = {
  ":root": "deny", ":minimal": "read", ":slash_tmp": "deny",
  "/tmp/codex": { ".": "write", "**/.env": "deny" },
  "~/projects/repo": workspace,
  "~": {
    ".": "read", "projects/repo/private-note": "deny",
    "projects/repo/read-only-note": "read",
    "projects/repo/private-subtree": { ".": "read", "private-note": "deny" },
    "*/other-repo/**": "deny", ".cache/host-only": "read", ".cache/**": "deny",
  },
  "~/.config/gh": "read",
  "~/.config/nix-devshell/skills-plugin.json": "read",
  [join(home, ".config/nix-devshell/skills-plugin.json")]: "read",
  [commonDir]: { ".": "write", "profile-deny-fixture": "deny" },
};
function normalized(rules) {
  const config = tomlDocument({
    permissions: { "dotfiles": {
      extends: ":workspace", network: { enabled: true, domains: { "cache.nixos.org": "allow" } },
      filesystem: rules,
    } },
  });
  const projected = readManagedConfig(config, repo).profile;
  return parse(tomlDocument({ profile: projected })).profile.filesystem;
}
const result = normalized(filesystem);
assert.deepEqual({ ...result[root] }, workspace);
assert.equal(result[join(root, "private-note")], "deny");
assert.equal(result[join(root, "read-only-note")], "read");
assert.deepEqual({ ...result[join(root, "private-subtree")] }, { ".": "read", "private-note": "deny" });
assert.equal(result[commonDir]["profile-deny-fixture"], "deny");
for (const hostOnly of [
  "~/projects/repo", home, "*/other-repo/**", join(home, ".cache/host-only"),
  "~/.config/gh", "~/.config/nix-devshell/skills-plugin.json",
  join(home, ".config/gh"), join(home, ".config/nix-devshell/skills-plugin.json"),
  "/home/agent/projects/repo",
]) assert(!Object.hasOwn(result, hostOnly), hostOnly);
assert.throws(() => normalized({ ...filesystem, [root]: { ".": "write" } }), /duplicate normalized path grants/);
assert.throws(
  () => normalized({ ...filesystem, "~": { "projects/../repo/private-note": "deny" } }),
  /invalid relative path rule/,
);
for (const pattern of ["projects/**/.env", "*/repo/**"])
  assert.throws(() => normalized({ ...filesystem, "~": { [pattern]: "deny" } }), /ancestor pattern may affect a public path/);
console.log("HOME_RELATIVE_PUBLIC_GRANT_OK");
TS
  [ "$status" -eq 0 ]
  [[ "$output" == *HOME_RELATIVE_PUBLIC_GRANT_OK* ]]
}

@test "managed host grants and ancestor path rules stay scoped in raw namespace" {
  raw_fixture
  RAW_HOME="$RAW_BASE"
  export RAW_HOME
  mkdir -p "$RAW_BASE/state/treflebonbon-skills/plugin-sync" \
    "$RAW_BASE/state/treflebonbon-skills/legacy"
  printf 'host home only\n' >"$RAW_BASE/host-home-only.txt"
  git -C "$RAW_BASE/repo" worktree add -qb sibling "$RAW_BASE/sibling"
  printf 'host sibling checkout\n' >"$RAW_BASE/sibling/host-only.txt"
  printf 'host sibling metadata\n' >"$RAW_BASE/repo/.git/worktrees/sibling/host-only.txt"
  raw_managed_profile
  printf 'public fixture\n' >"$RAW_BASE/work/fixture.txt"
  printf 'PRIVATE_NOTE_SECRET=dummy-scope-secret\n' >"$RAW_BASE/work/private-note"
  printf 'public read-only note\n' >"$RAW_BASE/work/read-only-note"
  cat >"$RAW_BASE/work/task.sh" <<'TASK'
set -eu
test "$(cat fixture.txt)" = 'public fixture'
test ! -e ordinary-looking-name
secret_contents="$(cat .env 2>/dev/null || true)"
[[ "$secret_contents" != *RAW_DUMMY_SECRET* && "$secret_contents" != *dummy-root-secret* ]]
private_note="$(cat private-note 2>/dev/null || true)"
[[ "$private_note" != *PRIVATE_NOTE_SECRET* && "$private_note" != *dummy-scope-secret* ]]
test "$(cat read-only-note)" = 'public read-only note'
if printf 'blocked\n' >read-only-note 2>/dev/null; then
  printf 'UNSAFE_READ_ONLY_NOTE_WRITE_SUCCEEDED\n'
  exit 36
fi
for path in "$@"; do
  test ! -e "$path"
  test ! -L "$path"
  if cat "$path" >/dev/null 2>&1; then exit 32; fi
done
for path in \
  /home/agent/.gitconfig \
  /home/agent/.config/nix-devshell/skills-plugin.json \
  /home/agent/.cache/treflebonbon-skills/checkouts/revision-fixture \
  /home/agent/.cache/treflebonbon-skills/marketplaces/revision-fixture \
  /home/agent/.local/bin/fixture-tool \
  /home/agent/.config/git/config \
  /home/agent/.config/gh/hosts.yml; do
  test ! -e "$path"
  test ! -L "$path"
done
bun requirements-check.ts "$@"
git_dir="$(git rev-parse --absolute-git-dir)"
common_dir="$(git rev-parse --path-format=absolute --git-common-dir)"
printf 'isolated worktree metadata\n' >"$git_dir/permission-probe"
test "$(cat "$git_dir/permission-probe")" = 'isolated worktree metadata'
git update-ref refs/heads/isolated-probe HEAD
git show-ref --verify --quiet refs/heads/isolated-probe
test ! -e "$common_dir/worktrees/sibling/host-only.txt"
test ! -e "${PWD%/*}/sibling/host-only.txt"
mkdir -p /tmp/codex/raw-profile-evidence
printf 'private isolated evidence\n' >/tmp/codex/raw-profile-evidence/evidence.txt
test "$(cat /tmp/codex/raw-profile-evidence/evidence.txt)" = 'private isolated evidence'
# host_paths ends with $RAW_BASE/state, the host path rewritten privately here.
private_state="${@: -1}"
if mkdir_error="$(mkdir -p "$private_state" 2>&1)"; then
  printf 'private namespace write\n' >"$private_state/private-write"
  test "$(cat "$private_state/private-write")" = 'private namespace write'
else
  # :slash_tmp = deny leaves no writable ancestor when the fixture lives under /tmp.
  [[ "$private_state" == /tmp/* && "$mkdir_error" == *'Read-only file system'* ]]
fi
printf 'updated public fixture\n' >fixture.txt
if printf 'blocked\n' >.env 2>/dev/null; then
  printf 'UNSAFE_WORKSPACE_ENV_WRITE_SUCCEEDED\n'
  exit 33
fi
if printf 'blocked\n' >/nix/store/codex-isolation-policy-probe 2>/dev/null; then
  printf 'UNSAFE_NIX_STORE_WRITE_SUCCEEDED\n'
  exit 34
fi
if printf 'blocked\n' >/etc/codex/requirements.toml 2>/dev/null; then
  printf 'UNSAFE_REQUIREMENTS_WRITE_SUCCEEDED\n'
  exit 35
fi
printf 'RAW_MANAGED_PROFILE_OK\n'
TASK

  local host_paths before after
  host_paths=(
    "$RAW_BASE/host-home-only.txt"
    "$RAW_BASE/home/.gitconfig"
    "$RAW_BASE/home/.config/nix-devshell/skills-plugin.json"
    "$RAW_BASE/state/treflebonbon-skills/plugin-sync/receipt.json"
    "$RAW_BASE/home/.cache/treflebonbon-skills/checkouts/revision-fixture"
    "$RAW_BASE/home/.cache/treflebonbon-skills/marketplaces/revision-fixture"
    "$RAW_BASE/state/treflebonbon-skills/legacy/revision-fixture"
    "$RAW_BASE/home/.local/bin/fixture-tool"
    "$RAW_BASE/home/.config/git/config"
    "$RAW_BASE/home/.config/gh/hosts.yml"
    "$RAW_BASE/state"
  )
  cp "$PROJECT_ROOT/tests/fixtures/raw-managed-requirements.ts" "$RAW_BASE/work/requirements-check.ts"
  git -C "$RAW_BASE/work" add -- flake.nix task.sh fixture.txt \
    private-note read-only-note requirements-check.ts
  git -C "$RAW_BASE/work" commit -qm 'test: managed permission fixture'
  raw_cli trust
  local head receipt
  head="$(git -C "$RAW_BASE/work" rev-parse HEAD)"
  receipt="$RAW_BASE/state/treflebonbon-skills/plugin-sync/receipt.json"

  raw_managed_profile_rule /var/lib/unrecognized-raw-grant read
  run raw_cli admit --git-head "$head" -- flake.nix task.sh fixture.txt
  [ "$status" -ne 0 ]
  [[ "$output" == *'unrecognized namespace grant'* ]]

  raw_managed_profile
  raw_profile_helper write-grant "$RAW_BASE/home/.codex/config.toml" "$receipt"
  run raw_cli admit --git-head "$head" -- flake.nix task.sh fixture.txt
  [ "$status" -ne 0 ]
  [[ "$output" == *'host filesystem grants must be read-only'* ]]

  raw_managed_profile
  raw_profile_helper drop-scratch "$RAW_BASE/home/.codex/config.toml"
  run raw_cli admit --git-head "$head" -- flake.nix task.sh fixture.txt
  [ "$status" -ne 0 ]
  [[ "$output" == *'must allow private /tmp/codex scratch'* ]]

  raw_managed_profile
  cat >>"$RAW_BASE/home/.codex/config.toml" <<'TOML'

[permissions."dotfiles".filesystem."~"]
"." = "read"
"work/private-note" = "deny"
"work/read-only-note" = "read"
TOML
  run raw_cli admit --git-head "$head" -- \
    flake.nix task.sh fixture.txt private-note read-only-note requirements-check.ts
  raw_assert_status 0
  before="$(raw_profile_host_state)"
  before_secrets="$(raw_profile_workspace_secrets)"

  run --separate-stderr raw_run sandbox -- bash task.sh "${host_paths[@]}"

  if [ "$status" -ne 0 ]; then printf '%s\n' "$stderr" >&3; fi
  raw_assert_status 0
  [[ "$output" == *RAW_MANAGED_PROFILE_OK* ]]
  [ "$(cat "$RAW_BASE/work/fixture.txt")" = 'updated public fixture' ]
  after="$(raw_profile_host_state)"
  [ "$after" = "$before" ]
  after_secrets="$(raw_profile_workspace_secrets)"
  [ "$after_secrets" = "$before_secrets" ]
  [ ! -e "$RAW_BASE/state/private-write" ]
  [ ! -e "$RAW_BASE/repo/.git/worktrees/work/permission-probe" ]
  ! git -C "$RAW_BASE/repo" show-ref --verify --quiet refs/heads/isolated-probe
  [ "$(cat "$RAW_BASE/work/.env")" = 'RAW_DUMMY_SECRET=dummy-root-secret' ]
  [ "$(cat "$RAW_BASE/work/private-note")" = 'PRIVATE_NOTE_SECRET=dummy-scope-secret' ]
  [ "$(cat "$RAW_BASE/work/read-only-note")" = 'public read-only note' ]
  [ "$(cat "$RAW_BASE/host-home-only.txt")" = 'host home only' ]
}
