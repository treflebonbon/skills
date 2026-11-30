#!/usr/bin/env bats

@test "isolated DNS bridge preserves the query, Unix HTTP and answer packets" {
  local root
  root="$(cd "$BATS_TEST_DIRNAME/../.." && pwd)"
  run unshare --user --map-current-user --net --keep-caps bash -p -c '
    set -eu
    printf 0 > /proc/sys/net/ipv4/ip_unprivileged_port_start
    ip link set lo up
    exec setpriv --inh-caps=-all --ambient-caps=-all "$@"
  ' _ "$root/lib/bun/run" run "$root/tests/fixtures/raw-dns-command.ts" \
      "$root/lib/bun/run" run "$root/lib/bun/raw-gateway-bridge.ts"
  [ "$status" -eq 0 ] || printf '%s\n' "$output" >&3
  [ "$status" -eq 0 ]
  printf '%s\n' "$output" | sed -n 's/^RAW_DNS //p' |
    jq -e --slurpfile expected "$root/tests/fixtures/raw-dns-python.json" '. == $expected[0].observed' >/dev/null
}

@test "isolated bridge startup waits for readiness and rejects failed or stalled bridges" {
  [ "$(uname -s)" = Linux ] || skip "raw bridge startup requires Linux namespaces"
  local root
  root="$(cd "$BATS_TEST_DIRNAME/../.." && pwd)"
  run "$root/lib/bun/run" run "$root/tests/helpers/raw-gateway-cases.ts" bridge-startup "$BATS_TEST_TMPDIR"
  [ "$status" -eq 0 ] || printf '%s\n' "$output" >&3
  [ "$status" -eq 0 ]
}
