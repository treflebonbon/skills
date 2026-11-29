# Real public raw entry fixtures. Only dummy, explicitly enumerated inputs enter.
raw_fixture() {
  raw_prerequisites || return
  RAW_BASE="$BATS_TEST_TMPDIR/raw"
  mkdir -p "$RAW_BASE/home/.codex" "$RAW_BASE/bin"
  git init -q "$RAW_BASE/repo"
  git -C "$RAW_BASE/repo" config user.name Fixture
  git -C "$RAW_BASE/repo" config user.email fixture@example.invalid
  git -C "$RAW_BASE/repo" commit --allow-empty -qm 'test: baseline'
  git -C "$RAW_BASE/repo" worktree add -qb task "$RAW_BASE/work"
  cp "$PROJECT_ROOT/bin/codex-worktree" "$RAW_BASE/bin/codex-worktree"
  chmod +x "$RAW_BASE/bin/codex-worktree"
  ln -s "$PROJECT_ROOT/bin/devshell-env" "$RAW_BASE/bin/devshell-env"
  cp "$PROJECT_ROOT/tests/fixtures/raw-codex/config.toml" "$RAW_BASE/home/.codex/config.toml"
  RAW_CA="${CODEX_ISOLATION_CA_BUNDLE:-${NIX_SSL_CERT_FILE:-${SSL_CERT_FILE:-}}}"
  [ -f "$RAW_CA" ]
  raw_flake
  printf 'RAW_DUMMY_SECRET=dummy-root-secret\n' >"$RAW_BASE/work/.env"
  printf 'dummy-renamed-secret\n' >"$RAW_BASE/work/ordinary-looking-name"
  printf 'dummy-other-worktree-secret\n' >"$RAW_BASE/repo/.env"
  mkdir "$RAW_BASE/work/nested"
  cp "$RAW_BASE/work/.env" "$RAW_BASE/work/nested/.env"
  cp "$RAW_BASE/work/.env" "$RAW_BASE/work/nested/renamed"
  printf 'test -z "${RAW_DUMMY_SECRET+x}"\n' >"$RAW_BASE/work/task.sh"
}

# raw entries run under an isolated HOME, so resolve the host cache before HOME changes.
raw_prerequisites() {
  export TREFLEBONBON_FILE_SAFETY_DIR="${TREFLEBONBON_FILE_SAFETY_DIR:-${XDG_CACHE_HOME:-$HOME/.cache}/treflebonbon-skills/file-safety}"
  local problems="" tools="" check="$BATS_TEST_TMPDIR/file-safety-check.ts" loaded tool path
  # Load the cache through the product module so its layout and checks stay in one place.
  printf 'import { openSync } from "node:fs";\nimport { native } from "%s/lib/bun/file-safety.ts";\nnative.fstatat(openSync("/", "r"), "tmp");\n' \
    "$PROJECT_ROOT" >"$check"
  if ! loaded="$("$PROJECT_ROOT/lib/bun/run" run "$check" 2>&1)"; then
    problems+="native file-safety cache を使えません（$TREFLEBONBON_FILE_SAFETY_DIR）: $(grep -m1 '^error:' <<<"$loaded" || printf '%s' "$loaded")"$'\n'
    problems+="  保存先を変える場合は、準備時と Bats 実行時に同じ TREFLEBONBON_FILE_SAFETY_DIR を export します。"$'\n'
  fi
  for tool in nix bash cat git codex gh bwrap bun unshare ip setpriv; do
    path="$(command -v "$tool")" && path="$(readlink -f "$path")" || path="見つかりません"
    [[ "$path" == /nix/store/* ]] || tools+="  $tool: $path"$'\n'
  done
  if [ -z "${CODEX_RAW_LAUNCHER:-}" ] || [ -z "${CODEX_RAW_LAUNCHER_SOURCE_SHA256:-}" ]; then
    problems+="raw launcher が選択されていません。Nix でビルドした raw-codex-launcher の store path を CODEX_RAW_LAUNCHER、その sourceSha256 を CODEX_RAW_LAUNCHER_SOURCE_SHA256 に export してください。"$'\n'
  fi
  if [ -n "$tools" ]; then
    problems+="raw isolation の tool は PATH 上で /nix/store の実体が必要です（unshare・setpriv は util-linux、ip は iproute2）:"$'\n'"$tools"
  fi
  if [ -n "$problems" ]; then
    printf 'raw Codex の Bats の前提が不足しています。\n%s' "$problems" >&2
    return 1
  fi
}

raw_flake() {
  python3 - "$RAW_BASE/work/flake.nix" "${1:-default}" <<'PY'
import json, platform, shutil, sys
from pathlib import Path
bash = Path(shutil.which('bash')).resolve().parents[1]
utils = Path(shutil.which('cat')).resolve().parents[1]
hook = 'test -z "${RAW_DUMMY_SECRET+x}"; test ! -e .env; test ! -e ordinary-looking-name; printf "run\\n" >> hook-calls; export HOOK_VAR=ready'
system = platform.machine() + "-linux"
Path(sys.argv[1]).write_text('''{ outputs = { self }: { devShells.%s.%s = builtins.derivation {
 name = "raw-test"; system = "%s"; builder = "%s/bin/bash"; args = [ "-c" "exit 0" ];
 outputs = [ "out" ]; PATH = "%s/bin:%s/bin"; PUBLIC_VAR = "normal"; shellHook = %s;
}; }; }''' % (system, sys.argv[2], system, bash, bash, utils, json.dumps(hook).replace('${', '\\${')))
PY
}

raw_cli() {
  env HOME="${RAW_HOME:-$RAW_BASE/home}" \
    CODEX_HOME="$RAW_BASE/home/.codex" XDG_STATE_HOME="$RAW_BASE/state" \
    CODEX_ISOLATION_CA_BUNDLE="$RAW_CA" \
    bash -c 'cd "$1"; shift; exec "$@"' _ "$RAW_BASE/work" "$RAW_BASE/bin/devshell-env" "$@"
}

raw_admit() {
  git -C "$RAW_BASE/work" add -- "$@"
  if ! git -C "$RAW_BASE/work" diff --cached --quiet; then
    git -C "$RAW_BASE/work" commit -qm 'test: public fixture'
  fi
  raw_cli trust
  raw_cli admit --git-head "$(git -C "$RAW_BASE/work" rev-parse HEAD)" -- "$@"
}

raw_run() {
  env HOME="${RAW_HOME:-$RAW_BASE/home}" \
    CODEX_HOME="$RAW_BASE/home/.codex" XDG_STATE_HOME="$RAW_BASE/state" \
    bash -c 'cd "$1"; shift; exec "$@"' _ "$RAW_BASE/work" "$RAW_BASE/bin/codex-worktree" "$@"
}

raw_assert_status() {
  if [ "$status" -ne "$1" ]; then printf '%s\n' "$output" >&3; fi
  [ "$status" -eq "$1" ]
}

raw_cleanup() {
  # Bats owns these disposable copied stores; make its normal cleanup possible.
  python3 - "$BATS_TEST_TMPDIR" <<'PY'
import os, sys
from pathlib import Path
for root, directories, _ in os.walk(sys.argv[1], followlinks=False):
    os.chmod(root, os.stat(root).st_mode | 0o700)
    directories[:] = [name for name in directories if not (Path(root) / name).is_symlink()]
PY
}
