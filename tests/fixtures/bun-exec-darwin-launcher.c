/* macOS 用。Linux と共用する portable launcher を、準備子を guardian の process group で動かす形のまま使う。 */
#ifndef _POSIX_C_SOURCE
#define _POSIX_C_SOURCE 200809L
#endif
/* macOS は _POSIX_C_SOURCE を定義すると SIGXFSZ などを隠すので、Darwin の拡張を有効にする。 */
#define _DARWIN_C_SOURCE
#define PROOF_MIN_ARGS 3
#define PROOF_AFTER_FRAME(frame, length) ((void)0)
#define PROOF_EXEC_ERROR_ENTRY(mode) "raw-codex-launcher"
#include "bun-exec-launcher.c"
