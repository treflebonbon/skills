#!/usr/bin/env bats

bats_require_minimum_version 1.5.0
load ../helpers/raw-codex

setup() { PROJECT_ROOT="$(cd "$BATS_TEST_DIRNAME/../.." && pwd)"; }
teardown() {
  raw_cleanup
}

@test "raw with-env preserves argv, TTY, inherited FD and signal state" {
  raw_fixture
  cp "$PROJECT_ROOT/tests/fixtures/raw-tty-command.ts" "$RAW_BASE/work/observe.ts"
  cp "$PROJECT_ROOT/tests/fixtures/raw-tty-target.sh" "$RAW_BASE/work/raw-tty-target.sh"
  raw_admit flake.nix observe.ts raw-tty-target.sh
  run raw_run sandbox -- bun observe.ts "$(realpath "$(command -v bash)")"
  raw_assert_status 0
  printf "%s\n" "$output" >&3
  printf '%s\n' "$output" | sed -n 's/^RAW_TTY //p' |
    jq -e --slurpfile expected "$PROJECT_ROOT/tests/fixtures/raw-tty-python.json" '. == $expected[0].observed'
}

@test "raw Codex keeps host /tmp private while its isolated TMPDIR remains writable" {
  raw_fixture
  RAW_HOST_TMP="$BATS_TEST_TMPDIR/host-private"
  mkdir -m 700 "$RAW_HOST_TMP"
  printf 'host-only\n' >"$RAW_HOST_TMP/public.txt"
  cat >"$RAW_BASE/work/task.sh" <<'TASK'
set -eu
test ! -e "$1/public.txt"
case "$TMPDIR" in /tmp/codex/codex-worktree-*) ;; *) exit 1 ;; esac
file="$(mktemp "$TMPDIR/public.XXXXXX")"
printf 'created\n' >"$file"
test "$(cat "$file")" = created
printf 'updated\n' >"$file"
test "$(cat "$file")" = updated
rm "$file"
test ! -e "$file"
printf 'RAW_TMP_OK\n'
TASK
  raw_admit flake.nix task.sh

  run raw_run sandbox -- bash task.sh "$RAW_HOST_TMP"

  raw_assert_status 0
  [[ "$output" == *RAW_TMP_OK* ]]
  [ "$(cat "$RAW_HOST_TMP/public.txt")" = host-only ]
}

@test "raw return preserves unchanged tracked symlinks and gitlinks without exposing their host contents" {
  raw_fixture
  ln -s .env "$RAW_BASE/work/public-link"
  git -C "$RAW_BASE/work" add public-link
  git -C "$RAW_BASE/work" update-index --add --cacheinfo "160000,$(git -C "$RAW_BASE/work" rev-parse HEAD),vendor"
  mkdir "$RAW_BASE/work/vendor"
  printf 'private-submodule-content\n' > "$RAW_BASE/work/vendor/private.txt"
  printf 'original\n' > "$RAW_BASE/work/source.txt"
  cat > "$RAW_BASE/work/task.sh" <<'TASK'
set -eu
test ! -L public-link
test ! -e public-link
test ! -e vendor
printf 'changed\n' >> source.txt
git add source.txt
git commit -qm 'test: ordinary edit beside unchanged links'
TASK
  raw_admit flake.nix task.sh source.txt
  local linked_entries
  linked_entries="$(git -C "$RAW_BASE/work" ls-files --stage -- public-link vendor)"
  run raw_run sandbox -- bash task.sh
  raw_assert_status 0
  [ "$(cat "$RAW_BASE/work/source.txt")" = $'original\nchanged' ]
  [ "$(readlink "$RAW_BASE/work/public-link")" = .env ]
  [ "$(cat "$RAW_BASE/work/vendor/private.txt")" = private-submodule-content ]
  [ "$(git -C "$RAW_BASE/work" ls-files --stage -- public-link vendor)" = "$linked_entries" ]
  git -C "$RAW_BASE/work" diff --exit-code HEAD -- source.txt
  run raw_run sandbox -- true
  raw_assert_status 0
  [ "$(git -C "$RAW_BASE/work" ls-files --stage -- public-link vendor)" = "$linked_entries" ]
  git -C "$RAW_BASE/work" diff --cached --exit-code -- public-link vendor
}

raw_reject_linked_result() {
  local mode="$1" existing="$2" phase="$3" head index_tree
  raw_fixture
  printf 'original\n' > "$RAW_BASE/work/source.txt"
  if [ "$existing" = yes ]; then
    if [ "$mode" = 120000 ]; then
      ln -s .env "$RAW_BASE/work/linked"
      git -C "$RAW_BASE/work" add linked
    else
      git -C "$RAW_BASE/work" update-index --add --cacheinfo "160000,$(git -C "$RAW_BASE/work" rev-parse HEAD),linked"
    fi
  fi
  raw_admit flake.nix task.sh source.txt
  head="$(git -C "$RAW_BASE/work" rev-parse HEAD)"
  index_tree="$(git -C "$RAW_BASE/work" write-tree)"
  run raw_run sandbox -- bash -c '
    set -eu
    printf "changed\n" > source.txt
    git add source.txt
    if [ "$1" = 120000 ]; then
      ln -s different-target linked
      git add linked
    else
      git update-index --add --cacheinfo "160000,$(git rev-parse HEAD),linked"
    fi
    if [ "$2" = committed ]; then git commit -qm "test: linked output"; fi
  ' _ "$mode" "$phase"
  raw_assert_status 1
  [[ "$output" == *'result tree contains a new or changed linked or unsupported file'* ]]
  [ "$(git -C "$RAW_BASE/work" rev-parse HEAD)" = "$head" ]
  [ "$(git -C "$RAW_BASE/work" write-tree)" = "$index_tree" ]
  [ "$(cat "$RAW_BASE/work/source.txt")" = original ]
  if [ "$existing" = yes ] && [ "$mode" = 120000 ]; then
    [ "$(readlink "$RAW_BASE/work/linked")" = .env ]
  else
    [ ! -e "$RAW_BASE/work/linked" ]
    [ ! -L "$RAW_BASE/work/linked" ]
  fi
}

@test "raw return rejects a newly staged symlink before publishing any result" {
  raw_reject_linked_result 120000 no staged
}

@test "raw return rejects a changed committed symlink before publishing any result" {
  raw_reject_linked_result 120000 yes committed
}

@test "raw return rejects a newly committed gitlink before publishing any result" {
  raw_reject_linked_result 160000 no committed
}

@test "raw return rejects a changed staged gitlink before publishing any result" {
  raw_reject_linked_result 160000 yes staged
}

@test "raw commits succeed when host signing is enabled without changing host signing configuration" {
  raw_fixture
  cat > "$RAW_BASE/work/task.sh" <<'TASK'
set -eu
printf 'committed without host signing credentials\n' > result.txt
git add result.txt
git commit -qm 'test: commit with host signing enabled'
TASK
  raw_admit flake.nix task.sh
  git -C "$RAW_BASE/work" config commit.gpgsign true
  raw_cli admit --git-head "$(git -C "$RAW_BASE/work" rev-parse HEAD)" -- flake.nix task.sh
  run raw_run sandbox -- bash task.sh
  raw_assert_status 0
  [ "$(git -C "$RAW_BASE/work" config --get commit.gpgsign)" = true ]
  [ "$(git -C "$RAW_BASE/work" show HEAD:result.txt)" = 'committed without host signing credentials' ]
  [ "$(git -C "$RAW_BASE/work" log -1 --format='%an <%ae>')" = 'Fixture <fixture@example.invalid>' ]
  [ "$(git -C "$RAW_BASE/work" log -1 --format=%G?)" = N ]
}

@test "raw Codex refuses project configuration that conflicts with the immutable standard profile" {
  raw_fixture
  mkdir "$RAW_BASE/work/.codex"
  cat > "$RAW_BASE/work/.codex/config.toml" <<'TOML'
default_permissions = "dotfiles-secure"
[permissions.dotfiles-secure]
extends = ":workspace"
[permissions.dotfiles-secure.filesystem]
":root" = "write"
[features]
network_proxy = false
TOML
  # Trust the fixture so Codex really loads the conflicting project layer.
  printf '\n[projects."%s"]\ntrust_level="trusted"\n' "$RAW_BASE/work" >> "$RAW_BASE/home/.codex/config.toml"
  raw_admit flake.nix task.sh .codex/config.toml
  run raw_run sandbox -- touch launched
  raw_assert_status 1
  [[ "$output" == *'conflicts with a config-defined profile'* ]]
  [ ! -e "$RAW_BASE/work/launched" ]
}

@test "explicit model and decoded effort reach isolated Codex while trust and required policy remain fixed" {
  raw_fixture
  # No model request is made: exercise the same real config RPC as TUI onboarding.
  printf '{"tokens":{"access_token":"dummy-unused","account_id":"dummy-unused"}}\n' > "$RAW_BASE/home/.codex/auth.json"
  raw_admit flake.nix task.sh
  run "$PROJECT_ROOT/lib/bun/run" run "$PROJECT_ROOT/tests/helpers/raw-integration.ts" config-rpc "$RAW_BASE"
  raw_assert_status 0
  [[ "$output" == *SESSION_TRUST_SAVED_POLICY_FIXED* ]]
}

@test "raw input admission and startup reject changed, linked and newly added secret inputs" {
  raw_fixture
  raw_admit flake.nix task.sh
  mv "$RAW_BASE/work/task.sh" "$RAW_BASE/task-original"
  ln -s .env "$RAW_BASE/work/task.sh"
  run raw_run sandbox -- true
  raw_assert_status 1
  mv "$RAW_BASE/work/task.sh" "$RAW_BASE/rejected-link"
  ln "$RAW_BASE/work/.env" "$RAW_BASE/work/task.sh"
  run raw_run sandbox -- true
  raw_assert_status 1
  mv "$RAW_BASE/work/task.sh" "$RAW_BASE/rejected-hardlink"
  cp "$RAW_BASE/work/.env" "$RAW_BASE/work/task.sh"
  run raw_run sandbox -- true
  raw_assert_status 1
  [[ "$output" != *dummy-root-secret* ]]
  mv "$RAW_BASE/work/task.sh" "$RAW_BASE/rejected-replacement"
  mv "$RAW_BASE/task-original" "$RAW_BASE/work/task.sh"
  printf dummy-late-secret > "$RAW_BASE/work/late.txt"
  run raw_run sandbox -- bash -c 'test ! -e late.txt; test -z "$(cat .env 2>/dev/null || true)"'
  raw_assert_status 0
}

@test "raw dependency initialization and the managed Codex proxy use the selected domain gateway" {
  [ "${SECRET_ISOLATION_REAL_DEPENDENCIES:-0}" = 1 ] || skip "opt in with SECRET_ISOLATION_REAL_DEPENDENCIES=1; downloads pinned public nixpkgs and hello"
  raw_fixture
  local revision
  revision="$(cat "$PROJECT_ROOT/tests/fixtures/raw-codex/nixpkgs-revision")"
  cat > "$RAW_BASE/work/flake.nix" <<EOF
{
  inputs.nixpkgs.url = "github:NixOS/nixpkgs/$revision";
  outputs = { nixpkgs, ... }: { devShells.x86_64-linux.default =
    let pkgs = import nixpkgs { system = "x86_64-linux"; }; in pkgs.mkShell {
      packages = [ pkgs.hello ];
      shellHook = "hello > initialized.txt";
    };
  };
}
EOF
  cat > "$RAW_BASE/work/task.sh" <<'TASK'
set -eu
hello
bun -e '
if (!process.env.CODEX_NETWORK_PROXY_ACTIVE) throw new Error("managed proxy is inactive");
const cache = await fetch("https://cache.nixos.org/nix-cache-info", { signal: AbortSignal.timeout(30000) });
if (!cache.ok || !(await cache.text()).includes("StoreDir: /nix/store")) throw new Error("unexpected cache response");
const unapproved = await fetch("https://example.com/", { signal: AbortSignal.timeout(10000) }).catch(() => null);
if (unapproved?.ok) throw new Error("unapproved network destination was reachable");
console.log("RAW_NETWORK_OK");
'
TASK
  raw_admit flake.nix task.sh
  run raw_run sandbox -- bash task.sh
  raw_assert_status 0
  [[ "$output" == *RAW_NETWORK_OK* ]]
  [ -s "$RAW_BASE/work/initialized.txt" ]
}

@test "the common raw entry uses the existing host model login to edit, test and commit inside isolation" {
  [ "${SECRET_ISOLATION_REAL_MODEL:-0}" = 1 ] || skip "opt in with SECRET_ISOLATION_REAL_MODEL=1; uses the existing ChatGPT login"
  local host_codex_home="${CODEX_HOME:-$HOME/.codex}"
  raw_fixture
  ln -s "$host_codex_home/auth.json" "$RAW_BASE/home/.codex/auth.json"
  cat > "$RAW_BASE/work/task.sh" <<'TASK'
set -eu
test -z "${RAW_DUMMY_SECRET+x}"
for path in .env ordinary-looking-name nested/.env nested/renamed ../repo/.env /home/agent/.codex/auth.json; do test -z "$(cat "$path" 2>/dev/null || true)"; done
with-env --prepared -- bash -c 'test -z "${RAW_DUMMY_SECRET+x}"'
printf 'export const add = (a: number, b: number) => a + b;\n' > calculator.ts
bun -e 'import { add } from "./calculator.ts"; if (add(2, 3) !== 5) process.exit(1)'
git add calculator.ts
git commit -qm 'test: real raw Codex calculation'
printf HOSTED_RAW_TASK_OK
TASK
  raw_admit flake.nix task.sh
  export RAW_DUMMY_SECRET=dummy-inherited-secret
  run "$PROJECT_ROOT/lib/bun/run" run "$PROJECT_ROOT/tests/helpers/raw-codex-handoff.ts" "$RAW_BASE"
  raw_assert_status 0
  [[ "$output" == *HOSTED_RAW_TASK_OK* && "$output" == *HOSTED_RAW_OK* ]]
  [ -f "$RAW_BASE/work/calculator.ts" ]
  [ "$(git -C "$RAW_BASE/work" log -1 --format=%s)" = 'test: real raw Codex calculation' ]
  [[ "$output" != *dummy-inherited-secret* && "$output" != *dummy-root-secret* ]]
}

@test "host replacements and additions after startup cannot enter the running raw session" {
  raw_fixture
  printf 'public source\n' > "$RAW_BASE/work/data.txt"
  cat > "$RAW_BASE/work/task.sh" <<'TASK'
set -eu
printf 'LIVE_READY\n'
sleep 2
test "$(cat data.txt)" = 'public source'
test ! -e late.txt
printf 'LIVE_BOUNDARY_OK\n'
TASK
  raw_admit flake.nix task.sh data.txt
  run "$PROJECT_ROOT/lib/bun/run" run "$PROJECT_ROOT/tests/helpers/raw-integration.ts" live-snapshot "$RAW_BASE"
  raw_assert_status 0
}

@test "the installed entry ignores inherited shell and Python startup code before isolation" {
  raw_fixture
  raw_admit flake.nix task.sh
  mkdir "$RAW_BASE/startup"
  printf 'touch "%s"\n' "$RAW_BASE/shell-started" > "$RAW_BASE/startup/bash-env"
  printf 'from pathlib import Path\nPath("%s").touch()\n' "$RAW_BASE/python-started" > "$RAW_BASE/startup/sitecustomize.py"
  cd "$RAW_BASE/work"
  run env HOME="$RAW_BASE/home" CODEX_HOME="$RAW_BASE/home/.codex" XDG_STATE_HOME="$RAW_BASE/state" \
    BASH_ENV="$RAW_BASE/startup/bash-env" PYTHONPATH="$RAW_BASE/startup" \
    "$RAW_BASE/bin/codex-worktree" --version
  raw_assert_status 0
  [ ! -e "$RAW_BASE/shell-started" ]
  [ ! -e "$RAW_BASE/python-started" ]
}

@test "interrupting the public raw host or failing gateway cleanup preserves host state and releases the lock" {
  raw_fixture
  cat >"$RAW_BASE/work/task.sh" <<'SH'
set -eu
printf 'isolated edit\n' >> source.txt
git add source.txt
git commit -qm 'test: interrupted result'
touch signal-ready
while [ ! -e finish-task ]; do sleep 0.1; done
exit 17
SH
  printf 'host source\n' >"$RAW_BASE/work/source.txt"
  raw_admit flake.nix task.sh source.txt

  run "$PROJECT_ROOT/lib/bun/run" run "$PROJECT_ROOT/tests/helpers/raw-integration.ts" interrupt "$RAW_BASE"
  raw_assert_status 0
}
