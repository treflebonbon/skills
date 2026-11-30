#!/usr/bin/env bats

bats_require_minimum_version 1.5.0

setup() { PROJECT_ROOT="$(cd "$BATS_TEST_DIRNAME/../.." && pwd)"; }

@test "raw Codex handoff keeps early turn events for only the requested thread and turn" {
  local base="$BATS_TEST_TMPDIR/handoff"
  mkdir -p "$base/bin" "$base/home" "$base/state"
  git init -q "$base/work"
  git -C "$base/work" config user.name Fixture
  git -C "$base/work" config user.email fixture@example.invalid
  git -C "$base/work" commit --allow-empty -qm 'test: handoff fixture'
  export RAW_HANDOFF_FAKE_SERVER="$PROJECT_ROOT/tests/helpers/fake-raw-codex-app-server.ts"
  printf '#!/usr/bin/env bash\nexec "%s" run "%s" "$@"\n' "$PROJECT_ROOT/lib/bun/run" "$RAW_HANDOFF_FAKE_SERVER" >"$base/bin/codex-worktree"
  chmod +x "$base/bin/codex-worktree"

  run "$PROJECT_ROOT/lib/bun/run" run "$PROJECT_ROOT/tests/helpers/raw-codex-handoff.ts" "$base"

  [ "$status" -eq 0 ] || printf '%s\n' "$output" >&3
  [[ "$output" == *'HOSTED_RAW_TASK_OK HOSTED_RAW_OK'* ]]
  [[ "$output" == *'RAW_HANDOFF_FINAL_ANSWER=HOSTED_RAW_OK'* ]]
  [[ "$output" != *'OTHER_THREAD_MESSAGE'* ]]
  [[ "$output" != *'OLD_TURN_MESSAGE'* ]]
}
