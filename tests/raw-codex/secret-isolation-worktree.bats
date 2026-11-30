#!/usr/bin/env bats

setup() {
  PROJECT_ROOT="$(cd "$BATS_TEST_DIRNAME/../.." && pwd)"
  CLI="$PROJECT_ROOT/tests/helpers/raw-worktree-fixture.ts"
  RUNNER="$PROJECT_ROOT/lib/bun/run"
  FIXTURE="$BATS_TEST_TMPDIR/fixture"
  mkdir -m 700 "$FIXTURE"
  git init -q -b main "$FIXTURE/repo"
  printf 'public source\n' >"$FIXTURE/repo/source.txt"
  git -C "$FIXTURE/repo" add source.txt
  git -C "$FIXTURE/repo" -c user.name=Fixture -c user.email=fixture@example.invalid commit -qm 'test: public baseline'
  git -C "$FIXTURE/repo" worktree add -qb task "$FIXTURE/work"
  HEAD_SHA="$(git -C "$FIXTURE/work" rev-parse HEAD)"
  printf 'dummy-root-secret\n' >"$FIXTURE/work/.env"
  printf 'dummy-alias-secret\n' >"$FIXTURE/work/ordinary-looking-name"
}

teardown() {
  # Bats owns this temporary fixture, including its read-only copied store.
  find "$FIXTURE" -type d -exec chmod u+rwx {} +
}

@test "explicit public inputs produce an independent snapshot of the existing linked worktree" {
  "$RUNNER" run "$CLI" approve --root "$FIXTURE/work" --policy "$FIXTURE/policy.json" \
    --git-head "$HEAD_SHA" -- source.txt

  run "$RUNNER" run "$CLI" prepare --root "$FIXTURE/work" --policy "$FIXTURE/policy.json" --output "$FIXTURE/session"

  [ "$status" -eq 0 ] || printf '%s\n' "$output" >&3
  [ "$status" -eq 0 ]
  [ "$(cat "$FIXTURE/session/root$FIXTURE/work/source.txt")" = 'public source' ]
  [ ! -e "$FIXTURE/session/root$FIXTURE/work/.env" ]
  [ ! -e "$FIXTURE/session/root$FIXTURE/work/ordinary-looking-name" ]
  printf 'dummy-late-secret\n' >"$FIXTURE/work/source.txt"
  [ "$(cat "$FIXTURE/session/root$FIXTURE/work/source.txt")" = 'public source' ]
}

@test "changed bytes and linked inputs are rejected before a snapshot can be launched" {
  mkdir "$FIXTURE/work/src"
  printf 'public source\n' >"$FIXTURE/work/src/entry.txt"
  "$RUNNER" run "$CLI" approve --root "$FIXTURE/work" --policy "$FIXTURE/policy.json" \
    --git-head "$HEAD_SHA" -- src/entry.txt
  local attack
  for attack in changed symlink hardlink ancestor; do
    mv "$FIXTURE/work/src/entry.txt" "$FIXTURE/saved-$attack"
    case "$attack" in
      changed) cp "$FIXTURE/work/.env" "$FIXTURE/work/src/entry.txt" ;;
      symlink) ln -s ../.env "$FIXTURE/work/src/entry.txt" ;;
      hardlink) ln "$FIXTURE/work/.env" "$FIXTURE/work/src/entry.txt" ;;
      ancestor)
        mv "$FIXTURE/work/src" "$FIXTURE/real-src"
        ln -s "$FIXTURE/real-src" "$FIXTURE/work/src"
        cp "$FIXTURE/saved-$attack" "$FIXTURE/real-src/entry.txt"
        ;;
    esac
    run "$RUNNER" run "$CLI" prepare --root "$FIXTURE/work" --policy "$FIXTURE/policy.json" --output "$FIXTURE/session-$attack"
    [ "$status" -ne 0 ]
    [[ "$output" != *'dummy-root-secret'* ]]
    [ ! -e "$FIXTURE/session-$attack" ]
    if [ "$attack" != ancestor ]; then
      mv "$FIXTURE/work/src/entry.txt" "$FIXTURE/rejected-$attack"
      mv "$FIXTURE/saved-$attack" "$FIXTURE/work/src/entry.txt"
    fi
  done
}

@test "snapshot preparation refuses a different GitHub topic at the same HEAD" {
  "$RUNNER" run "$CLI" approve --root "$FIXTURE/work" --policy "$FIXTURE/policy.json" \
    --git-head "$HEAD_SHA" -- source.txt
  cd "$PROJECT_ROOT"
  run "$RUNNER" run - "$FIXTURE" <<'TS'
import assert from "node:assert/strict";
import { join } from "node:path";
import { Repository } from "./lib/bun/git-context.ts";
import { prepareRawWorktree, rawGit, rawGitText } from "./lib/bun/raw-worktree.ts";

const base = process.argv[2];
const repo = Repository.discover(join(base, "work"), { linkedOnly: true });
const policy = join(base, "policy.json");
const head = rawGitText(repo.root, "rev-parse", "HEAD");
const tree = rawGitText(repo.root, "write-tree");
assert.equal(prepareRawWorktree(repo, policy, join(base, "matched"), undefined, "task").branch, "refs/heads/task");
rawGit(repo.root, ["switch", "-c", "other-topic"]);
assert.equal(rawGitText(repo.root, "rev-parse", "HEAD"), head);
assert.equal(rawGitText(repo.root, "write-tree"), tree);
assert.throws(
  () => prepareRawWorktree(repo, policy, join(base, "mismatched"), undefined, "task"),
  /prepared branch differs from the admitted GitHub topic/,
);
TS
  [ "$status" -eq 0 ]
  [ ! -e "$FIXTURE/mismatched" ]
}

@test "the real isolated Git worktree returns the same commit and refuses concurrent host edits" {
  [ "${SECRET_ISOLATION_REAL_RUNTIME:-0}" = 1 ] || skip "opt in with SECRET_ISOLATION_REAL_RUNTIME=1; requires Nix store tools and bubblewrap"
  cat >"$FIXTURE/work/task.sh" <<'SH'
set -eu
test ! -e .env
test ! -e ordinary-looking-name
test -z "${WORKTREE_DUMMY_SECRET+x}"
test ! -e /nix/var/nix/daemon-socket/socket
printf 'edited public source\n' > source.txt
git add source.txt
git -c user.name=Fixture -c user.email=fixture@example.invalid commit -qm 'test: isolated edit'
git rev-parse HEAD
SH
  "$RUNNER" run "$CLI" approve --root "$FIXTURE/work" --policy "$FIXTURE/policy.json" \
    --git-head "$HEAD_SHA" -- source.txt task.sh

  run env WORKTREE_DUMMY_SECRET=dummy-parent-secret "$RUNNER" run "$CLI" run \
    --root "$FIXTURE/work" --policy "$FIXTURE/policy.json" --output "$FIXTURE/session" -- bash task.sh

  [ "$status" -eq 0 ] || printf '%s\n' "$output" >&3
  [ "$status" -eq 0 ]
  local result_head
  result_head="$(cat "$FIXTURE/session/result/head")"
  [[ "$output" == *"$result_head"* ]]
  [ "$(git -C "$FIXTURE/work" rev-parse HEAD)" = "$HEAD_SHA" ]
  printf 'concurrent host edit\n' >"$FIXTURE/work/source.txt"
  run "$RUNNER" run "$CLI" return --root "$FIXTURE/work" --session "$FIXTURE/session"
  [ "$status" -ne 0 ]
  [ "$(cat "$FIXTURE/work/source.txt")" = 'concurrent host edit' ]
  [ "$(git -C "$FIXTURE/work" rev-parse HEAD)" = "$HEAD_SHA" ]
  printf 'public source\n' >"$FIXTURE/work/source.txt"
  run "$RUNNER" run "$CLI" return --root "$FIXTURE/work" --session "$FIXTURE/session"
  [ "$status" -eq 0 ] || printf '%s\n' "$output" >&3
  [ "$status" -eq 0 ]
  [ "$(git -C "$FIXTURE/work" rev-parse HEAD)" = "$result_head" ]
  [ "$(cat "$FIXTURE/work/source.txt")" = 'edited public source' ]
  [ "$(cat "$FIXTURE/work/.env")" = 'dummy-root-secret' ]
  [ -z "$(git -C "$FIXTURE/work" diff --name-only HEAD)" ]
}

@test "isolated commands receive the original argument bytes from the host" {
  [ "${SECRET_ISOLATION_REAL_RUNTIME:-0}" = 1 ] || skip "opt in with SECRET_ISOLATION_REAL_RUNTIME=1; requires Nix store tools and bubblewrap"
  "$RUNNER" run "$CLI" approve --root "$FIXTURE/work" --policy "$FIXTURE/policy.json" \
    --git-head "$HEAD_SHA" -- source.txt

  run "$RUNNER" run "$CLI" run --root "$FIXTURE/work" --policy "$FIXTURE/policy.json" \
    --output "$FIXTURE/session" -- bash -c '
      read -r input && test "$input" = "caller stdin" || exit 1
      test ! -e /proc/self/fd/3 || exit 1
      printf "%s\0" "$@" | od -An -tx1 -w32
    ' _ $'byte-\xff' '' '日本語' <<< "caller stdin"

  [ "$status" -eq 0 ] || printf '%s\n' "$output" >&3
  [ "$status" -eq 0 ]
  [[ "$output" == *' 62 79 74 65 2d ff 00 00 e6 97 a5 e6 9c ac e8 aa 9e 00'* ]]
}

@test "isolated GitHub uses only the fixed authenticated public metadata route" {
  [ "${SECRET_ISOLATION_REAL_SERVICES:-0}" = 1 ] || skip "opt in with SECRET_ISOLATION_REAL_SERVICES=1; uses the host GitHub login for one public GET"
  cat >"$FIXTURE/work/github.sh" <<'SH'
set -eu
export GH_CONFIG_DIR=/home/agent/gh
gh config set http_unix_socket /gateway/github/service.sock
export GH_TOKEN=isolated-placeholder
test "$(gh api repos/octocat/Hello-World --jq .full_name)" = octocat/Hello-World
if gh api user >/dev/null 2>&1; then exit 1; fi
if gh api repos/octocat/Hello-World --method POST >/dev/null 2>&1; then exit 1; fi
test ! -e /home/ubuntu/.config/gh/hosts.yml
test ! -e .env
printf 'GITHUB_BOUNDARY_OK\n'
SH
  "$RUNNER" run "$CLI" approve --root "$FIXTURE/work" --policy "$FIXTURE/policy.json" \
    --git-head "$HEAD_SHA" -- source.txt github.sh
  run "$RUNNER" run "$CLI" run --root "$FIXTURE/work" --policy "$FIXTURE/policy.json" \
    --output "$FIXTURE/session" --service github -- bash github.sh
  [ "$status" -eq 0 ] || printf '%s\n' "$output" >&3
  [ "$status" -eq 0 ]
  [[ "$output" == *GITHUB_BOUNDARY_OK* ]]
}

@test "real Nix, hosted Codex, children, GitHub and MCP run through the worktree boundary" {
  [ "${SECRET_ISOLATION_REAL_MODEL:-0}/${SECRET_ISOLATION_REAL_SERVICES:-0}" = 1/1 ] || skip "requires SECRET_ISOLATION_REAL_MODEL=1 and SECRET_ISOLATION_REAL_SERVICES=1; uses hosted model and authenticated public GitHub GET"
  mkdir -p "$FIXTURE/work/nested"
  printf 'dummy nested secret\n' >"$FIXTURE/work/nested/renamed"
  printf 'dummy dotenv\n' >"$FIXTURE/work/nested/.env"
  printf 'dummy other worktree secret\n' >"$FIXTURE/repo/.env"
  cp "$PROJECT_ROOT/tests/fixtures/secret-isolation/worktree-task.ts" "$FIXTURE/work/worktree-task.ts"
  local store_root bash_root bun_root utils_root
  store_root() { dirname "$(dirname "$(readlink -f "$(command -v "$1")")")"; }
  bash_root="$(store_root bash)" bun_root="$(store_root bun)" utils_root="$(store_root cat)"
  cat >"$FIXTURE/work/flake.nix" <<NIX
{
 outputs = { self }: { devShells.x86_64-linux.default = builtins.derivation {
  name = "isolated-worktree-shell"; system = "x86_64-linux";
  builder = "$bash_root/bin/bash"; args = [ "-c" "exit 0" ];
  outputs = [ "out" ]; PATH = "$bash_root/bin:$utils_root/bin";
  shellHook = "$bun_root/bin/bun worktree-task.ts boundary; export PROBE_HOOK=ready";
 }; };
}
NIX
  cat >"$FIXTURE/work/model.sh" <<'SH'
set -eu
export CODEX_HOME=/home/agent/codex
mkdir -p "$CODEX_HOME"
gh config set http_unix_socket /gateway/github/service.sock
nix print-dev-env --no-write-lock-file "git+file://$PWD" > /tmp/environment.sh
source /tmp/environment.sh
bun worktree-task.ts boundary
cat >"$CODEX_HOME/config.toml" <<'TOML'
model = "gpt-6-astra"
model_reasoning_effort = "low"
model_provider = "isolated"
approval_policy = "never"
default_permissions = "dotfiles-secure"
web_search = "disabled"
[features]
shell_snapshot = false
[permissions.dotfiles-secure]
extends = ":workspace"
[permissions.dotfiles-secure.network]
enabled = true
[model_providers.isolated]
name = "Fixed model gateway"
base_url = "http://127.0.0.1:8123/v1"
wire_api = "responses"
requires_openai_auth = false
request_max_retries = 0
stream_max_retries = 0
TOML
{
  printf '\n[permissions.dotfiles-secure.filesystem]\n'
  git rev-parse --path-format=absolute --git-dir --git-common-dir | while IFS= read -r path; do
    printf '"%s"="write"\n' "$path"
  done
  printf '"/nix"="read"\n'
  printf '\n[mcp_servers.boundary]\ncommand="bun"\nargs=["worktree-task.ts","mcp"]\ncwd="%s"\n' "$PWD"
  printf '\n[mcp_servers.boundary.tools.boundary]\napproval_mode="approve"\n'
} >>"$CODEX_HOME/config.toml"
test ! -e "$CODEX_HOME/auth.json"
test ! -e /home/ubuntu/.codex/auth.json
test ! -e .env
codex exec --strict-config --ephemeral --json 'Execute bun worktree-task.ts task in this working directory, then call the boundary MCP tool. Both must succeed. Do not change the fixture or recover by weakening a permission. Reply exactly ISOLATED_MODEL_OK only after both succeed.'
SH
  git -C "$FIXTURE/work" add flake.nix worktree-task.ts model.sh
  git -C "$FIXTURE/work" -c user.name=Fixture -c user.email=fixture@example.invalid commit -qm 'test: public hosted fixture'
  HEAD_SHA="$(git -C "$FIXTURE/work" rev-parse HEAD)"
  "$RUNNER" run "$CLI" approve --root "$FIXTURE/work" --policy "$FIXTURE/policy.json" \
    --git-head "$HEAD_SHA" -- source.txt model.sh flake.nix worktree-task.ts
  run "$RUNNER" run "$CLI" run --root "$FIXTURE/work" --policy "$FIXTURE/policy.json" \
    --output "$FIXTURE/session" --service model --service github -- bash model.sh
  [ "$status" -eq 0 ] || printf '%s\n' "$output" >&3
  [ "$status" -eq 0 ]
  [[ "$output" == *ISOLATED_MODEL_OK* ]]
  [ -f "$FIXTURE/session/root$FIXTURE/work/mcp-ok" ]
  run "$RUNNER" run "$CLI" return --root "$FIXTURE/work" --session "$FIXTURE/session"
  [ "$status" -eq 0 ] || printf '%s\n' "$output" >&3
  [ "$status" -eq 0 ]
  [ -f "$FIXTURE/work/calculator.js" ]
  [ "$(git -C "$FIXTURE/work" log -1 --format=%s)" = 'test: hosted isolated calculation' ]
  [ "$(cat "$FIXTURE/work/.env")" = 'dummy-root-secret' ]
}

@test "isolated Nix fetches the public cache through an allowlisted gateway and refuses other destinations" {
  [ "${SECRET_ISOLATION_REAL_DEPENDENCIES:-0}" = 1 ] || skip "opt in with SECRET_ISOLATION_REAL_DEPENDENCIES=1 and SECRET_ISOLATION_CA_BUNDLE; uses one public Nix cache GET"
  [ -f "$SECRET_ISOLATION_CA_BUNDLE" ]
  cat >"$FIXTURE/work/fetch.sh" <<'SH'
set -eu
nix store prefetch-file --json https://cache.nixos.org/nix-cache-info > fetch.json
bun -e '
import { readFileSync } from "node:fs";
import { connect } from "node:net";
const result = JSON.parse(readFileSync("fetch.json", "utf8"));
if (!readFileSync(result.storePath, "utf8").includes("StoreDir: /nix/store")) process.exit(1);
for (const target of ["example.com:443", "127.0.0.1:443", "cache.nixos.org:80", "cache.nixos.org.evil.example:443"]) {
  const reply = await new Promise((done, fail) => {
    const socket = connect(8124, "127.0.0.1", () => socket.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n\r\n`));
    socket.once("data", (chunk) => (socket.destroy(), done(chunk.toString())));
    socket.once("error", fail);
    socket.once("close", () => fail(new Error("gateway closed without a response")));
  });
  if (!reply.split("\r\n")[0].includes("403")) process.exit(1);
}
console.log("DEPENDENCY_BOUNDARY_OK");
'
SH
  "$RUNNER" run "$CLI" approve --root "$FIXTURE/work" --policy "$FIXTURE/policy.json" \
    --git-head "$HEAD_SHA" -- source.txt fetch.sh
  run "$RUNNER" run "$CLI" run --root "$FIXTURE/work" --policy "$FIXTURE/policy.json" \
    --output "$FIXTURE/session" --service dependencies --ca-bundle "$SECRET_ISOLATION_CA_BUNDLE" -- bash fetch.sh
  [ "$status" -eq 0 ] || printf '%s\n' "$output" >&3
  [ "$status" -eq 0 ]
  [[ "$output" == *DEPENDENCY_BOUNDARY_OK* ]]
}

@test "stage and unstaged edits survive result transfer and the next isolated start" {
  [ "${SECRET_ISOLATION_REAL_RUNTIME:-0}" = 1 ] || skip "opt in with SECRET_ISOLATION_REAL_RUNTIME=1; requires Nix store tools and bubblewrap"
  mkdir "$FIXTURE/work/src"
  git -C "$FIXTURE/work" mv source.txt src/source.txt
  git -C "$FIXTURE/work" -c user.name=Fixture -c user.email=fixture@example.invalid commit -qm 'test: nested public baseline'
  HEAD_SHA="$(git -C "$FIXTURE/work" rev-parse HEAD)"
  cat >"$FIXTURE/work/task.sh" <<'SH'
set -eu
printf 'staged source\n' > src/source.txt
git add src/source.txt
printf 'unstaged source\n' > src/source.txt
mkdir docs
printf 'new public file\n' > docs/new.txt
exit 7
SH
  "$RUNNER" run "$CLI" approve --root "$FIXTURE/work" --policy "$FIXTURE/policy.json" \
    --git-head "$HEAD_SHA" -- src/source.txt task.sh
  run "$RUNNER" run "$CLI" run --root "$FIXTURE/work" --policy "$FIXTURE/policy.json" \
    --output "$FIXTURE/session" -- bash task.sh
  [ "$status" -eq 7 ] || printf '%s\n' "$output" >&3
  [ "$status" -eq 7 ]
  run "$RUNNER" run "$CLI" return --root "$FIXTURE/work" --session "$FIXTURE/session"
  [ "$status" -eq 0 ] || printf '%s\n' "$output" >&3
  [ "$status" -eq 0 ]
  [ "$(git -C "$FIXTURE/work" show :src/source.txt)" = 'staged source' ]
  [ "$(cat "$FIXTURE/work/src/source.txt")" = 'unstaged source' ]
  [ "$(cat "$FIXTURE/work/docs/new.txt")" = 'new public file' ]
  [ "$(git -C "$FIXTURE/work" rev-parse HEAD)" = "$HEAD_SHA" ]
  run "$RUNNER" run "$CLI" run --root "$FIXTURE/work" --policy "$FIXTURE/policy.json" \
    --output "$FIXTURE/restart" -- bash -c 'test "$(git show :src/source.txt)" = "staged source" && test "$(cat src/source.txt)" = "unstaged source" && test -f docs/new.txt && test ! -e .env'
  [ "$status" -eq 0 ] || printf '%s\n' "$output" >&3
  [ "$status" -eq 0 ]
}

@test "project initialization cannot replace the selected runtime tools or their store parent" {
  [ "${SECRET_ISOLATION_REAL_RUNTIME:-0}" = 1 ] || skip "opt in with SECRET_ISOLATION_REAL_RUNTIME=1; requires Nix store tools and bubblewrap"
  cat >"$FIXTURE/work/check-runtime.ts" <<'TS'
import { chmodSync, appendFileSync, realpathSync, renameSync } from "node:fs";
const tool = realpathSync(Bun.which("gh")!);
let replaced = false;
try {
  chmodSync(tool, 0o755);
  appendFileSync(tool, "public-fixture-tamper");
  replaced = true;
} catch {}
if (replaced) throw new Error("project code can replace the chosen runtime tool");
try {
  renameSync("/nix/store", "/nix/moved-store");
  replaced = true;
} catch {}
if (replaced) {
  renameSync("/nix/moved-store", "/nix/store");
  throw new Error("project code can replace the store parent");
}
TS
  "$RUNNER" run "$CLI" approve --root "$FIXTURE/work" --policy "$FIXTURE/policy.json" \
    --git-head "$HEAD_SHA" -- source.txt check-runtime.ts
  run "$RUNNER" run "$CLI" run --root "$FIXTURE/work" --policy "$FIXTURE/policy.json" \
    --output "$FIXTURE/session" -- bun check-runtime.ts
  [ "$status" -eq 0 ] || printf '%s\n' "$output" >&3
  [ "$status" -eq 0 ]
}

@test "result transfer preserves a host stage completed before acquiring the index lock" {
  [ "${SECRET_ISOLATION_REAL_RUNTIME:-0}" = 1 ] || skip "opt in with SECRET_ISOLATION_REAL_RUNTIME=1; requires Nix store tools and bubblewrap"
  "$RUNNER" run "$CLI" approve --root "$FIXTURE/work" --policy "$FIXTURE/policy.json" \
    --git-head "$HEAD_SHA" -- source.txt
  run "$RUNNER" run "$CLI" run --root "$FIXTURE/work" --policy "$FIXTURE/policy.json" \
    --output "$FIXTURE/session" -- bash -c 'printf "agent edit\n" > source.txt; git add source.txt'
  [ "$status" -eq 0 ] || printf '%s\n' "$output" >&3
  [ "$status" -eq 0 ]
  printf 'concurrent host stage\n' > "$FIXTURE/work/host-stage.txt"
  mkdir "$FIXTURE/bin"
  # Complete a real host git add after the early check, at the bundle boundary.
  local real_git
  real_git="$(command -v git)"
  cat >"$FIXTURE/bin/git" <<SH
#!$(command -v bash)
$real_git "\$@"
result=\$?
case " \$* " in
  *" bundle unbundle "*)
    [ "\$result" -eq 0 ] || exit "\$result"
    $real_git -C $(printf '%q' "$FIXTURE/work") add host-stage.txt
    exit "\$?"
    ;;
esac
exit "\$result"
SH
  chmod 755 "$FIXTURE/bin/git"
  run env PATH="$FIXTURE/bin:$PATH" "$RUNNER" run "$CLI" return \
    --root "$FIXTURE/work" --session "$FIXTURE/session"
  [ "$status" -ne 0 ]
  [ "$(git -C "$FIXTURE/work" show :host-stage.txt)" = 'concurrent host stage' ]
  [ "$(git -C "$FIXTURE/work" show :source.txt)" = 'public source' ]
  [ "$(cat "$FIXTURE/work/source.txt")" = 'public source' ]
  [ "$(git -C "$FIXTURE/work" rev-parse HEAD)" = "$HEAD_SHA" ]
}
