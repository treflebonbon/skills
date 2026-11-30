#!/usr/bin/env bats

@test "GitHub socket permits only selected repository metadata and rejects secret and administrative routes" {
  local root
  root="$(cd "$BATS_TEST_DIRNAME/../.." && pwd)"
  mkdir "$BATS_TEST_TMPDIR/bin"
  cat > "$BATS_TEST_TMPDIR/bin/gh" <<'SH'
#!/bin/sh
case "$*" in
  'api repos/example/public --method GET') printf '{"full_name":"example/public","private":false,"default_branch":"main"}\n' ;;
  *) exit 70 ;;
esac
SH
  chmod +x "$BATS_TEST_TMPDIR/bin/gh"
  run env PATH="$BATS_TEST_TMPDIR/bin:$PATH" "$root/lib/bun/run" run "$root/tests/helpers/raw-gateway-cases.ts" github-routes
  [ "$status" -eq 0 ] || printf '%s\n' "$output" >&3
  [ "$status" -eq 0 ]
}

@test "topic publication validates real Git history and rejects unreviewed automation before invoking the publisher" {
  local root
  root="$(cd "$BATS_TEST_DIRNAME/../.." && pwd)"
  mkdir "$BATS_TEST_TMPDIR/bin"
  cat > "$BATS_TEST_TMPDIR/bin/gh" <<'SH'
#!/bin/sh
test -f "$GH_CONFIG_DIR/marker" || exit 71
test -z "${GH_TOKEN+x}${GITHUB_TOKEN+x}" || exit 72
case "$*" in
  'api repos/example/public --method GET') printf '{"full_name":"example/public","private":false,"default_branch":"main"}\n' ;;
  'api repos/example/public/git/trees/'*' --method GET') printf '{"tree":[]}\n' ;;
  *) exit 70 ;;
esac
SH
  chmod +x "$BATS_TEST_TMPDIR/bin/gh"
  local mode
  for mode in gh xdg home; do
    mkdir "$BATS_TEST_TMPDIR/$mode"
      run env DUMMY_HOST_SECRET=dummy-host-secret PATH="$BATS_TEST_TMPDIR/bin:$PATH" \
      "$root/lib/bun/run" run "$root/tests/helpers/raw-gateway-cases.ts" topic-push "$BATS_TEST_TMPDIR/$mode" "$mode"
    [ "$status" -eq 0 ] || printf '%s\n' "$output" >&3
    [ "$status" -eq 0 ]
  done
}

@test "GitHub PR writes are restricted to the selected topic and reject state changes and extra fields" {
  local root
  root="$(cd "$BATS_TEST_DIRNAME/../.." && pwd)"
  mkdir "$BATS_TEST_TMPDIR/bin"
  ln -s "$(command -v cat)" "$BATS_TEST_TMPDIR/bin/cat"
  cat > "$BATS_TEST_TMPDIR/bin/gh" <<'SH'
#!/bin/sh
case "$*" in
  'api repos/example/public --method GET') printf '{"full_name":"example/public","private":false,"default_branch":"main"}\n' ;;
  'api repos/example/public/git/trees/'*' --method GET') cat "$HOME/tree.json" ;;
  'api repos/example/public/pulls --method POST --input -')
    cat >/dev/null
    printf '{"number":7,"html_url":"https://github.com/example/public/pull/7","head":{"ref":"task","repo":{"full_name":"example/public"}},"base":{"ref":"main"}}\n' ;;
  *) exit 70 ;;
esac
SH
  chmod +x "$BATS_TEST_TMPDIR/bin/gh"
  printf '{"tree":[]}\n' > "$BATS_TEST_TMPDIR/tree.json"
  run env HOME="$BATS_TEST_TMPDIR" PATH="$BATS_TEST_TMPDIR/bin:$PATH" "$root/lib/bun/run" run "$root/tests/helpers/raw-gateway-cases.ts" pr-writes
  [ "$status" -eq 0 ] || printf '%s\n' "$output" >&3
  [ "$status" -eq 0 ]
}

@test "GitHub socket は分割送信された PR 本文を欠落なく受け付ける" {
  local root
  root="$(cd "$BATS_TEST_DIRNAME/../.." && pwd)"
  mkdir "$BATS_TEST_TMPDIR/bin"
  ln -s "$(command -v cat)" "$BATS_TEST_TMPDIR/bin/cat"
  cat >"$BATS_TEST_TMPDIR/bin/gh" <<'SH'
#!/bin/sh
case "$*" in
  'api repos/example/public --method GET') printf '{"full_name":"example/public","private":false,"default_branch":"main"}\n' ;;
  'api repos/example/public/git/trees/'*' --method GET') printf '{"tree":[]}\n' ;;
  'api repos/example/public/pulls --method POST --input -')
    cat >"$HOME/received.json"
    printf '{"number":7}\n' ;;
  *) exit 70 ;;
esac
SH
  chmod +x "$BATS_TEST_TMPDIR/bin/gh"
  run env HOME="$BATS_TEST_TMPDIR" PATH="$BATS_TEST_TMPDIR/bin:$PATH" "$root/lib/bun/run" run "$root/tests/helpers/raw-gateway-cases.ts" fragmented-body
  [ "$status" -eq 0 ] || printf '%s\n' "$output" >&3
  [ "$status" -eq 0 ]
}

@test "isolated gh reads typed fields from stdin and files while raw fields stay literal" {
  local root
  root="$(cd "$BATS_TEST_DIRNAME/../.." && pwd)"
  run "$root/lib/bun/run" run "$root/tests/helpers/raw-gateway-cases.ts" typed-fields "$BATS_TEST_TMPDIR"
  [ "$status" -eq 0 ] || printf '%s\n' "$output" >&3
  [ "$status" -eq 0 ]
}

@test "isolated gh reports a missing PR title before reading policy or contacting the gateway" {
  local root="$BATS_TEST_DIRNAME/../.."
  run "$root/lib/bun/run" run "$root/lib/bun/raw-github-client.ts" gh pr create --body 'public body'
  [ "$status" -eq 1 ]
  [[ "$output" == *'gh pr create requires --title'* ]]
}
