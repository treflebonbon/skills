#!/usr/bin/env bats

bats_require_minimum_version 1.5.0
load ../helpers/raw-codex

setup() {
  PROJECT_ROOT="$(cd "$BATS_TEST_DIRNAME/../.." && pwd)"
}

@test "raw fixture names the native cache preparation when the cache is missing" {
  export TREFLEBONBON_FILE_SAFETY_DIR="$BATS_TEST_TMPDIR/empty-cache"
  run raw_fixture
  [ "$status" -ne 0 ]
  [[ "$output" == *'lib/bun/run run lib/bun/prepare-file-safety.ts'* ]]
  [[ "$output" == *'TREFLEBONBON_FILE_SAFETY_DIR'* ]]
}

@test "raw fixture names isolation tools that do not come from the Nix store" {
  mkdir "$BATS_TEST_TMPDIR/bin"
  printf '#!/bin/sh\n' >"$BATS_TEST_TMPDIR/bin/unshare"
  chmod +x "$BATS_TEST_TMPDIR/bin/unshare"
  PATH="$BATS_TEST_TMPDIR/bin:$PATH" run raw_fixture
  [ "$status" -ne 0 ]
  [[ "$output" == *"unshare: $(readlink -f "$BATS_TEST_TMPDIR/bin/unshare")"* ]]
  [[ "$output" == *'/nix/store'* ]]
}

@test "raw fixture names the raw launcher selection when it is missing" {
  CODEX_RAW_LAUNCHER= run raw_fixture
  [ "$status" -ne 0 ]
  [[ "$output" == *'CODEX_RAW_LAUNCHER'* && "$output" == *'CODEX_RAW_LAUNCHER_SOURCE_SHA256'* ]]
}

@test "raw fixture keeps the runner diagnosis when the file-safety check cannot start" {
  mkdir "$BATS_TEST_TMPDIR/bin"
  printf '#!/bin/sh\necho 1.3.0\n' >"$BATS_TEST_TMPDIR/bin/bun"
  chmod +x "$BATS_TEST_TMPDIR/bin/bun"
  PATH="$BATS_TEST_TMPDIR/bin:$PATH" run raw_fixture
  [ "$status" -ne 0 ]
  [[ "$output" == *'native file-safety cache を使えません'*'Bun 1.4.4 以上が必要です'* ]]
}
