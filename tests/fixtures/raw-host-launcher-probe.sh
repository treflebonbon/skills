#!/bin/bash
# raw host launcher のテスト用 probe。
#   bun ARGS...  : 本物の Bun を包む偽 bun。launcher の検査後に cache の差し替えや停止を挟む。
#   hold MODE    : setsid で切り離した保持 process を起動し、pid を LAUNCHER_TEST_READY へ書く。
set -u
self="$(readlink -f "${BASH_SOURCE[0]}")"
role="$1"
shift

hold() {
  case "$1" in
  blocked | ignored)
    exec setsid -w "$LAUNCHER_TEST_OBSERVER" hold "$1" 2>"$LAUNCHER_TEST_READY"
    ;;
  *)
    exec setsid -w bash -c 'echo "prep-owned:$$:no-response" >&2; exec sleep 600' 2>"$LAUNCHER_TEST_READY"
    ;;
  esac
}

case "$role" in
hold) hold "$1" ;;
bun)
  case " $* " in
  *verify-raw-codex-launcher.ts*) ;;
  *) exec "$LAUNCHER_TEST_BUN" "$@" ;;
  esac
  "$LAUNCHER_TEST_BUN" "$@" || exit $?
  if [ -n "${LAUNCHER_TEST_REPLACE:-}" ]; then
    binary="${*: -2:1}/launcher"
    mv "$binary" "$binary.old"
    cp -p "$binary.old" "$binary"
  fi
  if [ -n "${LAUNCHER_TEST_STALL:-}" ]; then
    bash "$self" hold "$LAUNCHER_TEST_STALL"
    exit $?
  fi
  ;;
esac
