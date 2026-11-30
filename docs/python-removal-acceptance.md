# Python 実行依存の撤去: 受入の整理（#51）

[#29](https://github.com/treflebonbon/skills/issues/29) の受入条件に、#51 時点の証拠を対応付ける。#159 は #162 で完了した。残りの [#156](https://github.com/treflebonbon/skills/issues/156)（macOS 15 の旧 Python）は、macOS の旧 reviewer と専用テストの撤去と、再混入を止める静的検査で受け入れる。macOS 15 での実測は `ci.yml` の `macos-15` の結果で確認する（本文書の記録時点では未確認）。

## 対応環境と必要なツール

| 項目 | 内容 |
| --- | --- |
| Bun | 1.4.4 以上（CI と各 proof 文書の基準。下限未満の拒否は `typescript-evidence` の旧版 job で確認） |
| OS / architecture | Linux x86_64・aarch64、macOS aarch64、WSL2。raw isolation は Linux／WSL2 のみ |
| 追加ツール | Node.js 20.19+、npm、Bats 1.x、`jq`。raw Bats は Nix store の `unshare`・`setpriv`・`ip`・`bwrap` と Nix でビルドした raw launcher |
| Python 3 | 不要（#156 で macOS の旧 reviewer を撤去。ADR 0008） |

## 撤去したもの

- docstring 診断（`development/report-docstrings.py`、専用テスト、`report:docstrings`、lefthook の `docstrings` job）。
- `test:python`（`test:macos-python` へ置換。darwin 以外は何も実行しない）。
- Python の unittest 3 本（`test_raw_host_launcher`・`test_orca_sprites_pilot`・`test_raw_codex_package`）と、raw Codex の Bats が使う `.py` の helper・fixture、inline の Python。
- `raw-return.test.ts` の旧 Python 比較、隔離内 PATH への `python3` 追加、`delete-comment` 手順の埋め込み Python、proof の preflight の `python3`。

## 受入条件との対応

| #29 の受入条件 | 状態 | 証拠・残り |
| --- | --- | --- |
| 通常利用・開発・検証から Python 実行依存が解消 | **受入済み（macOS 実測は CI 待ち）** | #159 は #162、macOS の旧 reviewer は #156 で撤去 |
| 先行実証 5 境界の記録 | 受入済み（#33 ほか） | 起動・namespace・process/lock・Nix runtime は `docs/bun-*-proof.md`。macOS 分は #156（ADR 0008）。ファイル操作（#32）の記録 `docs/bun-file-safety-proof.md` と専用テストは peer 撤去（#97、`7a56da1`）で削除済みで、tree にはない。評価は `f3f9a67`（#55）で確認できる。製品の `lib/bun/file-safety.ts` について、tree に残るのは native module の cache 準備を検査する `tests/bun/raw-file-safety-cache.test.ts` で、ファイル操作の安全性そのものを検査する専用テストは残っていない |

| 公開 CLI の互換性 | 受入済み | 各 `docs/bun-*-proof.md` と `*-python.json` corpus。macOS の reviewer は旧 Python のまま |
| 比較用 corpus と旧記録の検査 | 受入済み | `tests/fixtures/*-python.json`。旧 Python との実行比較は撤去し固定 assertion に置換（同等性は corpus 側の証拠に依存） |
| Git metadata・policy・権限・隔離の維持 | Linux／WSL2 は受入済み | raw Bats を実 launcher で実行（下記）。macOS は準備子の process group まで（ADR 0008） |
| docstring 診断・専用テスト・入口の撤去 | **受入済み** | 本変更 |
| Python なしで型検査・通常入口・Node/Bats | **受入済み** | 静的検査 `test_repo_owned_executables_never_launch_python`（#156）。下記の mask 実行は #51 時点の記録 |
| payload へ書き込まない | 受入済み | `tests/bun/package-contract*.test.ts`。macOS の Python 版（`test_python_launcher_payload_immutability.py`）は #156 で撤去 |
| Bun・OS・ツール・外部切替の文書化 | 本文書と各 proof | 下記 |
| 実 CLI・実セッション・browser 受入の区別 | 変更なし | `docs/verification.md` |

## Python を隠した環境での実行（#51 時点、WSL2 x86_64、Bun 1.4.4）

#156 以降は、静的検査が Python の再混入を止める。以下は #51 時点の記録で、#156 では再実行していない。

全 interpreter（`/usr/bin/python3*` と Nix store の python）を mount namespace でマスクして実行した。

- `typecheck`・`format:check`: 成功。
- `test:bun`: 395 成功・190 skip・2 失敗。失敗は `raw-host-launcher.test.ts` の 2 件で、この環境（user namespace 内で `/tmp` の所有者が変わる）に起因すると推測しており、マスクなしの通常実行では全件成功した。
- 公開 Bats（`tests/*.bats`・`tests/cli/*.bats`）: 128 件、失敗なし。
- raw Bats は、現ソースから `nix build` した launcher を指定して**マスクなしで**実行した。raw-codex-integration などの 5 本で 45 成功、`isolated-github` 6 件と `secret-isolation-gateway` 2 件が成功、`secret-isolation-worktree` は `SECRET_ISOLATION_REAL_RUNTIME=1` で 11 件が通った（うち 6〜8 は opt-in の skip）。マスクした環境での raw Bats は未実行。
- **未確認:** 実モデル・実 GitHub・実 MCP・実依存取得の opt-in 検査、macOS・Linux aarch64 での実行、`tests/bun/raw-return.test.ts` の 1 件（bwrap 内で native file-safety module を読めず、移植前から失敗）。

## repo 外の呼び出し元と更新手順（実行は未実施）

各入口の切替は各 `docs/bun-*-proof.md` に記録済み。#51 で新しく生じる切替はない。

- `python3 <payload>/bin/…` や `python3 -m http.server` のような明示的な Python 起動が別環境にあれば、各入口の直接実行へ変更する（`bin/serve-local`、`bin/gh-review-thread`、`development/plugin-sessions`）。
- 旧 `python3 -m unittest` の直接呼出しは `lib/bun/run test tests/bun/<file>` へ変更する。対象: `tests/bun/raw-host-launcher.test.ts`（`RAW_HOST_LAUNCHER_CONTAINMENT` を指定）、`tests/bun/orca-sprites-pilot.test.ts`、`tests/bun/raw-codex-package.test.ts`。
- `npm run report:docstrings` の呼出しは廃止。pre-commit の `docstrings` job は消えた。
- dotfiles・flake 側の調査は #51 では実施していない（未確認）。

## #156 で撤去したもの

`lib/python/`、`bin/codex-reviewer` の darwin 分岐、`tests/cli/*.py` と `tests/cli/__init__.py`、`development/macos-python-tests.mjs`、`package.json` の `test:macos-python`、`lefthook.yml` の pre-push の呼出し、README と `docs/verification.md` の macOS 注記。

再混入は `tests/bun/package-contract.test.ts` の静的検査が止める。追跡された `*.py`（`tests/` 配下を含む）、python の shebang、起動面（`bin/`、`lib/`、`development/` の非テスト、`skills/**/scripts`、`package.json`、`lefthook.yml`、`.github/workflows`、`nix/`）での python の起動を検出し、許可リストは持たない。stub を書く `tests/**` の `.test.ts` と `.bats`、`*-python.json`、`docs/`、`skills/*/evals/` は対象外とする。
