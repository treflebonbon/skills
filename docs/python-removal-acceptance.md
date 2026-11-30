# Python 実行依存の撤去: 受入の整理（#51）

[#29](https://github.com/treflebonbon/skills/issues/29) の受入条件に、#51 時点の証拠を対応付ける。**#29 は未完了**。残りは [#156](https://github.com/treflebonbon/skills/issues/156)（macOS 15 の旧 Python）と [#159](https://github.com/treflebonbon/skills/issues/159)（raw launcher 実証の supervisor）。

## 対応環境と必要なツール

| 項目 | 内容 |
| --- | --- |
| Bun | 1.4.4 以上（CI と各 proof 文書の基準。下限未満の拒否は `typescript-evidence` の旧版 job で確認） |
| OS / architecture | Linux x86_64・aarch64、macOS aarch64、WSL2。raw isolation は Linux／WSL2 のみ |
| 追加ツール | Node.js 20.19+、npm、Bats 1.x、`jq`。raw Bats は Nix store の `unshare`・`setpriv`・`ip`・`bwrap` と Nix でビルドした raw launcher |
| macOS だけ Python 3 | `bin/codex-reviewer` の darwin 分岐と `test:macos-python`（ADR 0007） |

## 撤去したもの

- docstring 診断（`development/report-docstrings.py`、専用テスト、`report:docstrings`、lefthook の `docstrings` job）。
- `test:python`（`test:macos-python` へ置換。darwin 以外は何も実行しない）。
- Python の unittest 3 本（`test_raw_host_launcher`・`test_orca_sprites_pilot`・`test_raw_codex_package`）と、raw Codex の Bats が使う `.py` の helper・fixture、inline の Python。
- `raw-return.test.ts` の旧 Python 比較、隔離内 PATH への `python3` 追加、`delete-comment` 手順の埋め込み Python、proof の preflight の `python3`。

## 受入条件との対応

| #29 の受入条件 | 状態 | 証拠・残り |
| --- | --- | --- |
| 通常利用・開発・検証から Python 実行依存が解消 | **一部** | macOS の旧 reviewer（#156）と raw launcher 実証の supervisor（#159）が残る |
| 先行実証 5 境界の記録 | 受入済み（#33 ほか） | `docs/bun-*-proof.md`。macOS 分は #156 |
| 公開 CLI の互換性 | 受入済み | 各 `docs/bun-*-proof.md` と `*-python.json` corpus。macOS の reviewer は旧 Python のまま |
| 比較用 corpus と旧記録の検査 | 受入済み | `tests/fixtures/*-python.json`。旧 Python との実行比較は撤去し固定 assertion に置換（同等性は corpus 側の証拠に依存） |
| Git metadata・policy・権限・隔離の維持 | Linux／WSL2 は受入済み | raw Bats を実 launcher で実行（下記）。macOS は #156 |
| docstring 診断・専用テスト・入口の撤去 | **受入済み** | 本変更 |
| Python なしで型検査・通常入口・Node/Bats | **一部** | 下記。ただし #159 のテストは Python を使う |
| payload へ書き込まない | 受入済み | `tests/bun/package-contract*.test.ts`。macOS の Python 版は `test_python_launcher_payload_immutability.py` が残る |
| Bun・OS・ツール・外部切替の文書化 | 本文書と各 proof | 下記 |
| 実 CLI・実セッション・browser 受入の区別 | 変更なし | `docs/verification.md` |

## Python を隠した環境での実行（WSL2 x86_64、Bun 1.4.4）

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

## #156 完了時の撤去対象

`lib/python/`、`bin/codex-reviewer` の darwin 分岐、`tests/cli/test_*.py` と `tests/cli/__init__.py`、`development/macos-python-tests.mjs`、`package.json` の `test:macos-python`、`lefthook.yml` の pre-push、README と `docs/verification.md` の macOS 注記。
