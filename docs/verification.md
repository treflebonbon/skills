# 検証記録の入口

この文書は検証境界と記録方法の入口です。[受入](../GLOSSARY.md)した release PR の head の source SHA、payload hash、実 CLI の version、session 証跡は dotfiles の [Issue #540](https://github.com/treflebonbon/dotfiles/issues/540) に紐づく共有 QA report に記録します。受入の結果をこの repository へ追記する運用はしません（追記すると source SHA が変わるためです）。

## 受入で確認すること

受入では、以下を別々に確認します。版ごとの受入の結果は、その版の受入を行った時点の source SHA に対するものです。前の版の導入・session 証跡は、次の版の結果へ転用しません。

| 境界                 | 確認内容                                                                                                                            | 成功扱いに必要な証拠                                                             |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| package static       | 公開 skill の exact set、frontmatter、manifest version、license、依存表、resource links、npm lock URLs/integrity                    | `npm test`、`npm run format:check`、`npm run lint` の実行結果                    |
| fixture / quality    | source と導入済み payload の hash、runtime の source/version/content 不一致、nested Node/Bats の回帰                                | fixture の具体的な検出・拒否結果と suite の終了状態                              |
| official CLI install | Claude Code、Codex、Antigravity CLI それぞれが同一 full-SHA checkout から全 skill を導入し、version/source/content を一致させたこと | CLI version、実行コマンド、導入元 path、導入済み path、skill set と content hash |
| new session          | 各 runtime が公式名で全 skill を検出・呼出し、実際に読んだ SKILL.md と資源/補助 CLI の path を確認したこと                          | tool/command の実 path と成功・拒否状態。自己申告だけでは成功にしない            |
| App / IDE            | Antigravity App/IDE の公式配置案内                                                                                                  | 実機で試していない場合は未確認と記録                                             |

validator は manifest の受理、mock/fixture は指定分岐の挙動、公式 CLI install は runtime 配布境界、新規 session は実際の skill 呼出しを示します。それぞれ別の証拠として扱います。必須 CLI が無い場合の skip は未確認です。

最終 report には host OS/architecture、CLI の版、source revision、公式導入元、導入済み version、skill 名、実際に読まれた skill/resource path、実行した test suite、結果、拒否・未確認範囲を残します。資格情報、認証値、実ユーザー内容は出力・保存しません。

受入作業の host は WSL2 x86_64 です。dogfood fixture が `DOGFOOD_TEST_WSL=0` を使う場合、それは Linux browser route を選ぶ test override であり、Windows Chrome や WSL2 interop の実機検証とは数えません。WSL2 browser 経路は Windows-side 準備と実際の WSL2 host で別に確認します。

## 再実行する品質入口

開発依存として Node.js 20.19+、npm、Bun 1.4.4+、Bats Core 1.x、`jq` を用意します。TypeScript evidence の Bats は `npm test` と pre-push で実行され、Bun 1.4.4 以上を必要とします。旧版の拒否も確認する場合は、`TYPESCRIPT_EVIDENCE_OLD_BUN` に Bun 1.2.14 の実行ファイルの絶対パスを指定します。`npm run lint:sh` には `shfmt` と `shellcheck` も要ります。
`linux-process-proof.test.ts` の通常 `run` 監査fixtureは、Linuxかつ `/usr/bin/journalctl` が存在する環境で実行します。

`main` 向け PR では、`CI` workflow が `opened`・`synchronize`・`reopened` でコードを検査します。`PR タイトル` workflow は、この3イベントと `edited` で `conventional-commits` を実行します。タイトル・本文の編集ではコード CI を再実行せず、workflow ごとに concurrency group を分けるため、実行中のコード CI も取り消しません。

PR の base branch だけを変えた場合も `edited` になるため、変更後のコード CI は push または reopen で起動します。

CI の `bun-cli` は Bun 1.4.4 で型検査と `npm run test:bun` を実行します。次の標準 GitHub-hosted runner を使い、OS・host architecture・Bun の platform / architecture・版が期待値と一致しなければ fixture を始めず失敗します。runner の対応表は [GitHub の公式資料](https://docs.github.com/en/actions/reference/runners/github-hosted-runners#standard-github-hosted-runners-for-public-repositories)を参照します。

| 検証対象      | runner             | host architecture | Bun platform / architecture |
| ------------- | ------------------ | ----------------- | --------------------------- |
| Linux x86_64  | `ubuntu-latest`    | `x86_64`          | `linux / x64`               |
| Linux aarch64 | `ubuntu-24.04-arm` | `aarch64`         | `linux / arm64`             |
| macOS aarch64 | `macos-15`         | `arm64`           | `darwin / arm64`            |

各 job の summary に、実際の checkout SHA と PR head SHA、runner、実測した OS / kernel・architecture・Bun 版、導入・環境照合・型検査・fixture の結果と fixture log の末尾20行を記録します。導入失敗や未実行も `always()` の記録 step に残します。PR の checkout は通常 merge commit なので、PR head と実際に検査した checkout を区別します。

後続の portable なファイル操作・process / lock の実証は、`tests/bun/` にテストを追加し、同じ `npm run test:bun` を3つの環境で実行します。この matrix は合成 fixture と型検査だけを対象にし、実モデル・実 browser・認証・Nix / raw isolation を呼びません。summary と通常の job log を証拠とし、artifact の upload や cache の拡張は行いません。

実測結果は対象 HEAD の各 job summary と fixture log で確認します。runner が定義されていても、未実行・環境不一致・導入失敗・required test の skip は未確認です。Linux x86_64 の結果を macOS / Linux aarch64 の証拠として転用せず、必要な環境の成功が揃うまで実証完了や後続 ticket の解禁を判断しません。fixture の成功も、実 CLI session や OS ごとの受入とは別の証拠です。

`typescript-evidence` の旧版 job では共用起動の拒否も検査します。

process 置換・TTY・signal・FD と lock の比較は [Bun process / lock の実証](bun-process-lock-proof.md)に記録します。旧契約との不適合を検出するテストの成功は、方式の採用や後続 ticket の解禁を意味しません。

namespace・UID/GID mapping・capability・loopback の比較は [Bun namespace の実証](bun-namespace-proof.md)に記録します。実 namespace のテストは Linux / WSL2 で `NAMESPACE_PROOF_REAL=1` を明示して実行します。通常 CI の skip と実測の成功を区別し、必要な OS と配布環境の確認が揃うまで採用と後続の依存解除を判断しません。

Nix store の Bun・closure・生成 wrapper と書込み先の実証は [Bun Nix runtime の実証](bun-nix-runtime-proof.md)に記録します。実隔離の検査は Linux / WSL2 で `NIX_BUN_PROOF_REAL=1` を明示し、Nix store の tool と bubblewrap を使って実行します。通常 CI の skip を採用や本番 runtime の受入の証拠にはしません。

準備済みホスト launcher を通した `codex-reviewer` の同一 PID・終了状態・signal・拒否は、`RAW_HOST_LAUNCHER_CONTAINMENT=namespace`（または `cgroup`）を指定した `lib/bun/run test tests/bun/codex-reviewer.test.ts` で確認します。指定しない場合は旧 Python corpus との argv・grant・拒否の照合と、未準備時の停止だけを実行します。macOS では指定なしで準備済み launcher を通した検査と、準備子の process group の終了（SIGINT、launcher 単独の SIGKILL）まで実行します（ADR 0008）。

raw 専用 C launcher の正常起動、launcher 単独の SIGKILL、および選択した実行体と closure の照合は、明示的にビルドした成果物を `RAW_LAUNCHER_PROOF` に、テスト専用の static 観測実行体を `RAW_LAUNCHER_PROOF_OBSERVER` に指定して実行します。 [実行手順と検証結果](raw-codex-launcher-proof.md)

CI の `typescript-evidence` は Bun 1.4.4 と `ast-grep 0.42.1` で `tests/helpers/rop-typescript-evidence.test.ts` を実行し、別の Bun 1.2.14 ジョブで `unavailable` による拒否を確認します。旧版 job のドライバーだけは明示的な設定無効化付きで旧 Bun から直接実行し、共用 runner の最低版チェックとは区別します。対応版では実物の `ast-grep` の版を先に確認するため、ツール不足で native テストがスキップされた結果を成功扱いしません。旧版の拒否テストは専用ジョブで必ず実行します。

CI の `domain-modeling-studio` は、`scripts/build.mjs` で再生成したテンプレートが commit 済みの `dist/` と一致することを確かめ、Node suite と browser workflow（`npm --prefix skills/product-guide/studio run test:browser`）を実行します。browser workflow は lock に固定した Playwright とその Chromium を一時ディレクトリへ導入して使います。

Orca の内部 browser で質問シートを開く手順は、2026-12-11 に実機で確認しました（Linux WSL2 上の Orca、ブラウザはペアのデスクトップ側で表示）。`tab create --url file://…` は成功を返して空白のタブ（`data:` URL）を残し、`goto` の `file:` は `browser_client_page_navigation_invalid` で拒否され、`exec --command "read"` は `browser_client_exec_unsupported` で使えませんでした。`serve-local` の loopback URL は同じページに `goto` で開け、通常の `snapshot` で `<sessionId> / <roundId>` の1行を完全一致で確認でき、同じファイルを次のラウンドに更新して `reload` すると表示が変わり、古いラウンドの行は通らなくなりました。終了時は、自分が開いたページだけを `tab close` し、`serve-local` を停止しました。ペアではない（同じ host の）Orca の構成は、確認していません。

CI の `ui-grill-with-docs` は Bun 1.4.4 を導入し、`npm --prefix skills/ui-grill-with-docs run test:browser` で、生成した質問シートの実 browser 検査（カード移動・矢印キー・回答保持・未回答ジャンプ・コピー・再読込後の復元・狭幅・dark mode の図）を実行します。lock に固定した Playwright とその Chromium を一時ディレクトリへ導入して使い、`npm test` には含めません。シートの生成・検証（`tests/bun/ui-grill-sheet.test.ts`）と TikZ 変換スクリプト（`tests/bun/ui-grill-tikz.test.ts`、偽の `lualatex`・`pdftocairo` を使う）は通常の Bun suite で実行します。実物の `lualatex` と `pdftocairo` による変換は、両ツールのある環境で代表図を1つ変換して表示まで確認するもので、CI では実行しません。

実物の変換は、2026-12-11 に次の環境で確認しました（#186）。Linux（WSL2）、TeX Live 2025（nixpkgs `texlive-2025-r78234`、LuaHBTeX 1.22.0、`luatexja` 20260130.1、`haranoaji` 20250811）、poppler 26.11.0。日本語入りの代表図（申請者・承認者・差し戻し）が、`tikz-to-svg.ts` で変換でき、`validateSvg` を通り、生成したシートで light・dark の両方で読めること、font database がない新しい `HOME` でも約 6 秒で変換できることを確認しました。確認で、出荷済みの設定が実物では動かないことが分かり、直しました。`--safer` は `luaotfload` が中止するので外しました。読み取り制限は `openin_any=p` だと `luaotfload` のフォント読み込みが失敗するので、`openin_any=r`（書き込みは `openout_any=p` のまま）にしました。`--no-shell-escape` は、`os.execute` と `\write18` による外部コマンドの実行を止めることを、`--shell-escape` との対照で確認しました。一方、Lua の `io.open` による読み取りは `openin_any` では止まらないため、図のソースに `\directlua` などを書けないようにする事前検査が、その側の実際の防壁です。実物のテスト（`real_conversion_of_a_japanese_figure_passes_the_svg_check`）は、両ツールがある環境でだけ実行され、ない環境ではスキップされます。

個別のブラウザー検証で追加の npm 依存が必要な場合も、対象の `package.json` と `package-lock.json` を checkout 外の一時ディレクトリにコピーし、そこで `npm ci` を実行します。

```sh
npm ci --prefix development
npm run format:check
npm test
npm run lint
npm run lint:sh
```

ローカルの `npm test` では、実証 CLI が checkout の SHA を照合します。実行中は同じ worktree の `HEAD` と追跡対象ファイルを固定し、その worktree でのコミットや checkout は検証の終了後に行います。特定のコミットの検証結果として記録する場合は、開始時と終了時の `git rev-parse HEAD` が対象 SHA と一致することを確認します。

`lint:sh` が検査するのは、`shfmt` が `bin/` のシェルスクリプトと `lib/bun/run`、`development/plugin-sessions`、`tests/cli/git-push-topic.bats`、`shellcheck` が `bin/` のシェルスクリプトと `lib/bun/run`、`development/plugin-sessions` です（`-S warning` 以上。info と style は見ません）。対象のファイルを commit するときは、pre-commit hook が実行します。CI では走りません。

report と質問シートの loopback 配信、旧 HTTP corpus、専用 root と process の開始終了は [配信の移行記録](bun-loopback-proof.md)と `tests/bun/serve-local.test.ts` で確認します。

worker-readiness の独立検証は `tests/bun/orca-worker-readiness.test.ts` と `tests/cli/orca-worker-readiness.bats` で確認します。

devShell の TypeScript 準備は `lib/bun/run test tests/bun/devshell-environment.test.ts` で検証します。一時 Git worktree と fake Nix を使い、旧版の trust record の bytes と mode、Nix の argv、shellHook 後の環境、旧 `with-env` の prepared context、reasoning effort の TOML 入力を比較します。通常の Bun テストは保存済み corpus を読み込みます。 [旧版の corpus](../tests/fixtures/devshell-environment-python.json)

#44 の raw 入力登録は、一時 linked worktree で TypeScript の `admitRawInputs` を呼び出し、旧 `bin/devshell-env admit` が保存した JSON と埋め込み TOML の bytes、mode、拒否理由を比較します。旧版は `d3958cf04c26610103ecd05d1d88ef2890950a1d` の Python 3.14.7 で採取しました。公開 `devshell-env admit` は同じ TypeScript module を呼び出します。 [旧版の corpus](../tests/fixtures/raw-admission-python.json)

通常の Bun テストは GitHub policy の schema を比較します。入力登録全体を再検証する Linux／WSL2 では、既存の Node.js と Node-API header、C compiler、Nix の `bunx`、`node`、`uvx` および公開 CA bundle を用意します。ADR 0004 の履歴から復元した Node-API を payload 外で明示ビルドしてから、比較を実行します。

```sh
mkdir -p -m 700 /tmp/codex &&
  raw_admission_cache="$(mktemp -d /tmp/codex/raw-admission.XXXXXX)" &&
  export TREFLEBONBON_FILE_SAFETY_DIR="$raw_admission_cache" &&
  export RAW_ADMISSION_TEST_CA="${CODEX_ISOLATION_CA_BUNDLE:?公開 Nix CA bundle を指定してください}" &&
  lib/bun/run run lib/bun/prepare-file-safety.ts &&
  lib/bun/run test tests/bun/raw-admission.test.ts tests/bun/raw-file-safety-cache.test.ts
```

TypeScript の入力登録では、GitHub policy ファイルを物理パスで指定します。旧 Python が受理した祖先 symlink も拒否するため、symlink を含むパスを指定していた場合は、移行時に実体のパスへ変更します。公開入力に含まれる `.git` の要素は ASCII の大文字小文字を区別せず拒否します。この 2 件は旧版の記録を使い、強化後の拒否を検証します。

#45 が利用する隔離内の資産は `lib/bun/devshell-environment.ts`、その依存 `git-context.ts`・`cli-path.ts`・`coordination-json.ts`・`strict-json.ts`、および Bun の共用起動に必要な `run`・`bunfig.toml`・`tsconfig.json` です。準備前に呼び出し元の `PATH` で `env` を探し、shellHook の後に `env -0` で環境を取得します。Nix の coreutils への symlink が見つかった場合はそのパスを使い、`argv[0]` で `env` が選ばれるようにします。UTF-8 でない環境の bytes は旧ダンプと同じ surrogate escape で返るため、launcher へ渡す側で元の bytes に戻して検証します。ホスト側の起動と結果返却も同じ TypeScript runtime に接続しています。 [隔離内の切り替え #45](https://github.com/treflebonbon/skills/issues/45) [host の切り替え #48](https://github.com/treflebonbon/skills/issues/48)

#47 の `returnRawResult(repo, session)` は、旧 Python の admission・snapshot 記録を読み、書き戻した HEAD を返します。一時 linked worktree で `returnRawResult` を実行し、Git の ref と index、ファイルの bytes と mode、更新した入力記録、競合時やファイル設置失敗時に残る snapshot と bundle を固定した期待値と照合します（旧 `2296bea803251eb76a077f21e0602d89059acb32` の `return` との実行比較は撤去済み）。途中の I/O 障害では先行するファイル操作が残り得ます。公開入口からも同じ返却処理を使います。利用側 flake と外部 caller の手順は raw Codex の利用手順を参照します。 [利用手順](raw-codex-isolation.md#利用側-flake-の更新) [結果返却 #47](https://github.com/treflebonbon/skills/issues/47) [host の切り替え #48](https://github.com/treflebonbon/skills/issues/48)

この opt-in 検査（`RAW_RETURN_TEST=1`）には Linux／WSL2、Git、Bun 1.4.4 以上と、#44 と同じ Node-API header・C compiler を使います。旧 Python 実装との比較は撤去し、旧実装で確認した期待値は Bun 版の assertion に固定しています。TypeScript は本人所有の private な session・入力記録を要求し、他ユーザー所有、グループまたはその他のユーザーが書込み可能なファイル、set-id・sticky bit、symlink を拒否します。snapshot の作業ディレクトリが欠けているか、読み取り開始後に移動・差し替えられた場合は返却を中止します。空の deny mount target は既存の返却と同様に対象から外します。Git bundle の検査に使った一時リポジトリは処理の終了時に片付けます。

`prepare` は `session.json` を mode `0600` で作成します。以前の umask でグループ書込みが付いた記録を使う場合は、セッションを使うプロセスを停止し、物理パス上のセッションディレクトリが本人所有の mode `0700`、`session.json` が本人所有のリンク数1の通常ファイルであることを確認します。そのファイルだけを `chmod 600` で直してから返却を再試行します。

所有者の比較には、PATH 上の `bwrap` と非特権 user namespace が必要です。一般ユーザーで実行し、別ユーザー所有の公開ファイルを一時 mount namespace 内で読み取り専用にマウントします。

```sh
mkdir -p -m 700 /tmp/codex &&
  raw_return_cache="$(mktemp -d /tmp/codex/raw-return.XXXXXX)" &&
  export TREFLEBONBON_FILE_SAFETY_DIR="$raw_return_cache" &&
  lib/bun/run run lib/bun/prepare-file-safety.ts &&
  RAW_RETURN_TEST=1 lib/bun/run test tests/bun/raw-return.test.ts
```

`gh-review-thread` の旧 CLI 出力・段階別失敗・返信と resolve の順序は [移行記録](bun-review-thread-proof.md)、`tests/bun/gh-review-thread.test.ts` と `tests/cli/gh-review-thread.bats` で確認します。実 GitHub への返信・resolve は行わず、fake `gh` の argv と応答を比較します。

導入 smoke と session の `run/check`、旧証跡・native argv・process group の比較は [移行記録](bun-plugin-sessions-proof.md)と `tests/bun/plugin-{smoke,sessions,session-process}.test.ts` で確認します。通常 suite は fake CLI だけを使い、実公式導入・実モデルの opt-in と分けます。

package／一般 skill の契約、TypeScript evidence ドライバーと dogfood／WSL2 browser の fixture は [品質検査の移行記録](bun-quality-fixtures-proof.md)にまとめます。静的契約は `tests/bun/package-contract.test.ts` と `public-skills.test.ts`、旧拒否 corpus と payload snapshot は対応する fixture テストで確認します。browser fixture の補助は Bun を使い、実 browser の受入とは区別します。

他のシェルファイルは対象外です。そのうち次の Bats 4 ファイルは、`.editorconfig` の `indent_size = 2` で `shfmt -l` に差分が出ることを確認しました。対象へ足すときは、先に整形を揃えます。`devshell-env`、`isolated-github`、`raw-codex-integration`、`secret-isolation-worktree`。他の対象外のファイルは、差分の有無を確認していません。

`npm test` は Bun CLI の型検査・`tests/bun/` の Bun suite、dogfood / product-guide の studio 形式 / WSL2 browser package の Node suite、`pr-screenshots` のコメント添付・Dogfood・WSL2 browser package・raw Codex の Bats fixture、および公開 `tests/*.bats` と `tests/cli/*.bats` を実行します。通常 suite は実 browser suite を起動しません。`npm run test:plugin-cli` は3 CLI すべてを要求する install smoke test で、モデルを呼ぶ実 session の証拠にはなりません。

raw Codex の Bats は、[raw Codex の必要な環境](raw-codex-isolation.md#必要な環境)を満たすホストで実行します。実行前に次の 3 点を用意します。fixture は raw 入口を分離した `HOME` で起動しますが、native cache の場所は `HOME` を差し替える前にホストの値（`TREFLEBONBON_FILE_SAFETY_DIR`、`XDG_CACHE_HOME`、`~/.cache` の順）で決めて引き継ぎます。前提が欠けている場合は、fixture が不足している項目と準備方法を表示して失敗します。skip による成功扱いにはしません。

- `lib/bun/run run lib/bun/prepare-file-safety.ts` で準備した native file-safety cache。既定以外の場所を使う場合は、準備時と Bats の実行時に同じ `TREFLEBONBON_FILE_SAFETY_DIR` を export します。
- PATH 上で Nix store の実体に解決される `nix`、`bash`、`cat`、`git`、`codex`、`gh`、`bwrap`、`bun`、util-linux の `unshare`・`setpriv`、iproute2 の `ip`。
- Nix でビルドした raw launcher の store path を指す `CODEX_RAW_LAUNCHER` と、その `sourceSha256` を指す `CODEX_RAW_LAUNCHER_SOURCE_SHA256`。 [利用側 flake の準備](raw-codex-launcher-proof.md#利用側-flake-と-45-への引継ぎ)

## product-guide のブラウザ受入

リポジトリのルートで実行します。全件検査では HTML の生成前に Chromium、Firefox、WebKit を順に起動し、ページの作成と JavaScript の実行を確認して閉じます。失敗するとブラウザ名と原因を表示して停止します。どちらのコマンドも、現行の CLI と同梱の Studio テンプレートで 19 ページ（公開 wiki・document・Studio 各 6 例と内部 wiki 1 例）を生成し、Bun の Chromium 検査 2 件（印刷を含む）と下表の検査を実行します。

| コマンド                                 | ブラウザ                  | 幅（px）                  | 検査数   |
| ---------------------------------------- | ------------------------- | ------------------------- | -------- |
| `npm run test:product-guide:browser`     | Chromium                  | 320、1280                 | 38 通り  |
| `npm run test:product-guide:browser:all` | Chromium、Firefox、WebKit | 320、375、768、1280、1440 | 285 通り |

PR の `product-guide-browser` は通常 38 通りです。product-guide 本体（Studio を含む）、関連する検査と入力例、共用 Bun、ルートの `package.json`、CI またはリリースの workflow に変更があれば、同じジョブで 285 通りを実行します。差分を取得できない場合は失敗します。release PR での CI 起動に依存せず、`main` 更新時も release-please の実行前に読み取り専用ジョブで 285 通りを検査します。失敗すると release PR の作成・更新と公開処理が止まります。

- Bun の必須 2 件は各テストの完了記録で確認します。ほかのテストが成功しても必須のスキップは失敗です。
- ブラウザごとに公開 wiki（`public`）、内部 wiki（`internal`）、`document`、`studio` の成功数と予定数を表示します。ブラウザ・形式・例名・幅の組み合わせを照合し、重複、予定外、未実行があれば合計が同じでも失敗します。表示検査で失敗すると、その組み合わせと原因を表示して停止します。
- wiki と document では食い違いの冒頭通知と巻末へのリンク、判断の保留、未確認手順の除外、長い担当名と送受信者名、入れ子の長い業務区分名、工程の入出力を扱い、本文と図の採番、図種、説明、文字のはみ出しを検査します。工程図の例では、用語説明が確認日・画面上の表記・引用符のない操作名・文書の機能 ID に混ざらず、本文の初出に付くことを検査します。内部 wiki では根拠欄を開き、パスと注記が保たれることも確認します。通常の Bun テストでも公開版・内部版・文書版で、各図の SVG と本文・代替リスト・遷移表・キャプションの整合を確認します。
- Studio では単一操作、イベントと参照モデルの分岐、複数操作、分岐の併用、イベントの共有、複数段階で、表示の重なりとレビュー対象の選択を検査します。失敗時はログのブラウザとバージョン、形式、例名、幅を確認します。

### ブラウザの選び方

- 導入済みの Playwright を指定するには、`PRODUCT_GUIDE_PLAYWRIGHT_MODULE` に `index.mjs` の絶対パスを設定します。`STUDIO_PLAYWRIGHT_MODULE` も利用できます。明示指定が最優先です。ブラウザ本体を別に配置した場合は `PLAYWRIGHT_BROWSERS_PATH` を指定します。
- Nix シェルまたは Nix の Node.js では、Studio の `package-lock.json` と同じ版の `playwright-core` と、必要なブラウザのリビジョンが揃った `playwright-browsers` を Nix ストアから選びます。同じ版の候補が複数ある場合は、ブラウザ情報を読み取れない候補や必要な情報が欠けた候補を飛ばします。選択した版とパスをログに表示し、ブラウザのホームには一時ディレクトリを使います。全件検査では Mesa の EGL と DRI が揃えば、未設定の描画用環境変数を補います。
- Ubuntu CI では従来どおり一時ディレクトリで `npm ci` と `playwright install --with-deps` を実行します。ローカルで対応する Nix 版が見つからない場合は、固定版の Playwright とブラウザを取得します。OS の依存ライブラリは自動で導入しません。

WebKit の起動確認で `libxslt.so.1` などの不足が出た場合は、エラーにある実行パスを確認します。`~/.cache/ms-playwright` はダウンロード版です。Nix では対応するブラウザ一式と Mesa を用意し、手動指定が自動選択を妨げていないか確認します。手動で描画を設定する場合は `LIBGL_ALWAYS_SOFTWARE=1`、`EGL_PLATFORM=surfaceless`、`WEBKIT_DISABLE_COMPOSITING_MODE=1` を使い、`__EGL_VENDOR_LIBRARY_FILENAMES` と `LIBGL_DRIVERS_PATH` を同じ Mesa の `share/glvnd/egl_vendor.d/50_mesa.json` と `lib/dri` に向けます。

### リリース時の手動確認

実データの読みやすさや実機の Safari など、上記の自動検査で扱わない項目は人が確認し、結果と未確認の項目を記録します。

1. 実在の機能（このリポジトリ自身）のモデルから `internal` と `public` を生成し（全図種が揃わなければ補助の fixture で補う）、`index.html` だけをブラウザで開く。
2. ネットワークを遮断した状態で開き、外部読込みの失敗や欠けた表示がないこと。
3. 機能目次・見出しリンクで移動でき、`internal` の「根拠を表示」をキーボード（Tab・Enter・Space）だけで開閉できること。
4. 印刷プレビューで本文が読め、折りたたみの内容が表示されること。
5. 提案の機能が現行の節・目次にないこと。状態と区分が色以外の文字でも分かること。
6. `public` の `index.html` に、コミット ID・パス・シンボル・根拠区分のバッジ・根拠の節・SVG 内の根拠ラベルと破線がないこと（ページのソースを検索する）。`internal` では、根拠が折りたたみ（「根拠を表示」）で残り、Enter と Space で開閉できること。
7. 図（流れ図・判断図・状態遷移図・ストーリー図）が表示され、ブラウザのズーム（200% 以上）とスクロール領域のキーボード操作で読めること。各図に、同じ内容の文章か表（判断図は入れ子の一覧、状態遷移図は遷移表、ストーリー図は一覧）が併記されていること。区分や線種が色以外でも分かること。印刷プレビューでも図が欠けないこと。
8. 本文と図に、確認した事実（コードで確認・承認済み判断）だけがあること。推測と未確認の主張は、巻末の「確認できていない事項」に平文で出ること。食い違いが 1 件以上あるとき、冒頭に件数と巻末の食い違いの節への誘導が出て、食い違いのある機能は「必要な対応は確定していません」になること。
9. 幅 320・375・1280・1440 で横スクロールがなく（図のスクロール領域を除く）、日本語の代替フォントへ差し替えても、SVG の文字が枠から溢れず、ラベル同士が重ならないこと。
10. 提案の機能、比較版（`baseline` と `changes`）、320 幅を回帰として確認する。

実ブラウザの自動化は CI の対象外です。実行できなかった項目は未確認と記録します。

### 記録の方法

実施ごとに、日付・対象のコミット・ブラウザと実施手段・手順 1〜7 の結果（確認済み / 未確認と理由）を次の形式で追記します。

### 実施記録: 2026-11-13（#69、`playwright-cli` の Chromium、1400 幅と 360 幅）

- 対象コミット: `7068b4b`（初回の実施）。script を外した `dff433f` では、目次移動と現在位置だけを再確認した（手順 3 の注記のとおり）。それ以降のコミットでは再実施していない。
- 手段: `playwright-cli` で実 Chromium を操作。`file:` は拒否されたため、127.0.0.1 の一時 HTTP サーバー（`internal` と `public` を生成した親ディレクトリ）から配信。架空モデルは「請求書申請ガイド」。
- 手順 2（外部通信）: 確認済み。読込み中のリクエストは `index.html` の 1 件のみ（外部 0 件）で、HTML に script・外部参照・フォント指定はない（`document.fonts` は 0 件）。読込み後にコンテキストを offline にして操作した。offline での再読込みは loopback も遮断されるため行っていない。
- 手順 3（キーボード）: 確認済み。Tab の最初の停止はスキップリンク、次が目次。目次で Enter すると `#feature-1` へ移動し、その目次項目に「▶」と太字が付く（CSS の `:target` と `:has()` による。スクロール追従はしない）。`summary` は Enter と Space で開閉でき、フォーカスは 3px の枠線で見える（初回実施時の確認。script を外した再実施では目次移動と現在位置のみ再確認し、`summary` の開閉は再確認していない）。
- 手順 4（印刷）: 一部確認済み。`print` メディアの emulate で、閉じた折りたたみの内容が全て表示され（画面では閉じたまま）、全面スクリーンショットで本文が読めることを目視した。実際の印刷ダイアログと用紙への出力は未確認。
- 手順 5: 確認済み（目視）。提案は「提案（現行の機能ではありません）」の別枠にあり、目次にない。状態と区分は文字のバッジ、食い違いは「注意」の文字と記号で示される。
- 手順 6（`public` のソース検索）は自動テストで確認済み。ブラウザでの `public` 表示は未確認。
- 追加: 360 幅で横スクロールなし。本文 16px・行間 約 1.85。80rem 以上の幅では目次が左に固定される（#74 で 88rem 以上へ変更）。ダークモード表示・200% ズーム・スクリーンリーダーは未確認（#74 の実施記録で一部を確認）。

### 実施記録: 2026-11-13（#74、`playwright-cli` の Chromium）

- 対象コミット: `eb3da50` の上で、のちに `0349240` として commit した変更を加えた作業ツリー。commit 後のブラウザでの再確認はしていない。その後の `18e71b5`（型と定義表の整理）は、fixture から生成した `internal` と `public` の出力が変更の前後で同一であることだけを確認した。`7fc5da0` 以降（`public` の検査の変更）はブラウザでは未確認。
- 手段: 架空の実文 fixture（`tests/fixtures/product-guide-model.json`、機能 6 件・長い見出し 1 件・提案 1 件・未調査・矛盾・入れ子フロー 2 件）から `internal` と `public` を生成し、127.0.0.1 の一時 HTTP サーバーから配信して `playwright-cli` で操作。環境は Linux（WSL2）上の Chromium 1 種類のみ。
- 確認済み:
  - 狭い画面: 360 幅と 320 幅で、図のスクロール領域を除き横スクロールなし。長い見出しは折り返され、目次・本文とも崩れない。
  - ズーム: ブラウザのズームそのものは操作できないため、200% 相当の 640 幅と、1280 幅（2560 幅の 200%）で代替した（代替であり、実際のズーム操作は未確認）。
  - ダークモード（`set-color-scheme dark`）: 背景・本文・図の線と文字・リンクが読める。目視。コントラスト比の計測は未実施。
  - 印刷（`set-media print`、794 幅）: 閉じた折りたたみ 45 件がすべて表示され、図が欠けず、横はみ出しなし。実際の印刷ダイアログは未確認。
  - 図（Dagre・ELK.js）の実表示: 表示される。SVG の文字の右端が枠の右端より内側に収まることを、通常のフォントと、フォールバック想定の `DejaVu Sans` へ強制した場合の両方で実測した（余白 12px 以上）。
  - `summary` の開閉: script のない出力で、フォーカスした `summary` が Enter と Space で開閉する。フォーカス枠は 3px。
  - 外部通信: 読込みは `index.html` のみ。console の唯一のエラーは一時サーバーの `favicon.ico` 404。
  - フォールバック: この環境の日本語フォントは Noto CJK 系のみ。日本語フォントが全くない環境、Hiragino・Yu Gothic・Meiryo での表示は未確認。
- 見つけて直した問題:
  1. 1280〜1407 幅で、固定の目次と本文の間隔が 8px ほどしかなく窮屈だった。目次を固定する下限を 80rem から 88rem へ上げた（それ未満は本文の前に置く）。
  2. 本文の行長が 48rem（全角約 48 字）で、日本語には長かった。42rem へ縮めた。あわせて `word-break:auto-phrase`（対応ブラウザで文節単位の折返し）と、見出しの `text-wrap:balance`、本文の `text-wrap:pretty` を足した。非対応のブラウザでは従来の折返しになる。
  3. 入れ子の図で、同じ区分（社員 → 上長 → 社員）を往復する流れが 1 つの枠へ集められ、矢印が枠の外を大きく迂回して上から下の順に読めなかった。連続する手順ごとに別の枠にした。
- 残る未確認: Safari・Firefox・スマートフォン実機、実際のブラウザのズーム操作と印刷ダイアログ、日本語フォントがない環境、スクリーンリーダー、コントラスト比の計測、`word-break:auto-phrase` の非対応ブラウザでの折返し幅。
- **非エンジニアによるレビューは未実施**。この記録の確認項目は、レビューではなく表示の確認である。

### 2026-11-24 の実施記録（#74、Chrome for Testing 153.0.8010.12）

- `79fd4f1` の CLI で `tests/fixtures/product-guide-model.json` から `internal` と `public` を生成し、WSL2 上の Chrome を Playwright と CDP で操作した。
- 幅 320 CSS px で、長い機能名は目次と本文の両方で 3 行に折り返された。ページ幅とスクロール幅はともに 320 CSS px で、横スクロールは図の領域内に収まった。
- 幅 1440 CSS px で開き、Chrome の `tabs.setZoom` で 200% に変更した。`tabs.getZoom` が `2` を返し、表示幅とスクロール幅はともに 720 CSS px になった。目次は固定表示から本文の前に移り、見出しと目次のテキストが表示幅内に収まった。
- 幅 320 CSS px で、長い見出しに使われたフォントを CDP で確認した。通常時の Noto Sans CJK JP と、先頭に存在しないフォントを指定したときの IPAPGothic の両方で、見出しと目次が表示幅内に収まった。ダークモードでも文字とリンクを目視した。
- オフラインで両版の `index.html` を `file:` で開けた。Tab と Enter で本文と調査範囲へ移動でき、目次でリンク先が太字になった。長い見出しと未確認事項へのリンクが動作し、`internal` の根拠を Enter と Space で開閉できた。印刷メディアでは 45 件の根拠が展開され、A4 の PDF を出力できた。
- 調査範囲と未確認事項へたどり着きやすいように、目次に直接リンクを追加した。必要な対応と例外を図より上へ移し、図に「流れ図」という見出しを付けた。調査範囲の小見出しの階層も修正した。狭い画面の文節単位の折返しでは行末に空きが目立ったため、画面幅に応じて通常の折返しを使うようにした。
- 目次の強調は、リンク移動や履歴操作で URL のフラグメントが変わるときに切り替わる。ブラウザー間で共通に使える CSS で判定し、単体 HTML をスクリプトなしで開けるようにした。
- 非エンジニア本人のレビュー、他のブラウザーと端末、日本語フォントがない環境、スクリーンリーダー、実機での印刷は未確認。

### 実施記録: 2026-12-15（#238、#230 の受入、Windows 側の headless Chrome）

- 対象: 統合ブランチ `treflebonbon/fix-product-guide-cognitive` の先頭 `50a6206a021ac7fb5b4a074435a9fe6ce89a825a`。スクリプトの修正（下の「見つけて直した問題」）は、この記録と同じ変更に含まれる。
- 実機能: このリポジトリの「リリースの流れ」。機能は 4 件（PR タイトルの検査、release PR の自動作成、release PR の受入とリリース、CI の自動検査）と、提案中の 1 件（GitHub App の token への切替）。根拠は `release-please-config.json`、workflow、`CHANGELOG.md`、`.release-please-manifest.json`、ADR-0001、`GLOSSARY.md`。判断図（release PR の自動作成）、状態遷移図（release PR の受入とリリース）、ストーリー図（3 件）は、実機能のデータで作った。補助の fixture は使っていない。
- 実モデルに確定した食い違いはない。ADR-0001 は CI の三つの役割を列挙するが、他の検査を禁じる文はなく、`ci.yml` の job が 4 つあることを食い違いとは言えない。この点は、確認できていない事項（`unconfirmed`）として記録した。食い違いの通知と、食い違いのある機能の対応の保留は、テストと補助モデルだけで確かめており、実機能のモデルでは確かめていない。推測の主張（既存の release PR の更新）と、確認できない事項（リポジトリ設定）は、巻末の「確認できていない事項」へ回ることを確認した。
- エージェントの実行: エージェントが `SKILL.md` だけを読んで、`collect-evidence`、モデルの手書き（`writingRules: "1"` 付き）、`validate`、`generate`（`internal` と `public`）、比較版（`baseline` は `v0.4.5`、`changes` 2 件）を通した。実行に使ったモデルは `docs/verification-assets/product-guide/` の `model.json` と `model-vs.json` に収めた。生成物（`out/`、`shots/`）は repo の外の `$HOME/product-guide-acceptance-230/` に置いた。
- 手段: `playwright-cli` の wrapper（Windows 側の headless Chrome）。wrapper は `file:` を拒否するため、127.0.0.1 の一時 HTTP サーバーから配信した。外部ネットワークは、127.0.0.1 以外の要求をすべて `abort` するルートで遮断し、読込みの要求は `index.html` の 1 件で外部 0 件だった。読込み後に offline にしても、目次の移動と図の表示は変わらなかった。
- 確認済み:
  - 幅 320・375・1280・1440 の 4 幅 × 2 版 × 2 構成（単独と比較版）で、横スクロールなし。SVG 内の文字は viewBox と各ノードの枠に収まる（`getBBox` で計測）。
  - 200% ズーム: 実際のズーム操作ではなく、640 CSS px の viewport と `deviceScaleFactor` 2 で代替した。横スクロールなし、目次は本文の前に移る。
  - ダークモード（`prefers-color-scheme: dark`）: 背景 `#161616`、本文 `#eee`。図の線と文字は読める（目視）。
  - 印刷（`print` メディア）: `internal` の折りたたみ 35 件がすべて表示され、図が欠けず、横はみ出しなし。A4 の PDF を出力できた。
  - キーボード: 最初の Tab はスキップリンクで、Enter で `#main` へ移る。続く Tab は目次、スクロールできる図の領域（7 件すべて `tabindex=0`、`role=region`、図の種類ごとの `aria-label`）の順。フォーカス枠は 3px。`internal` の「根拠を表示」は Enter で開き Space で閉じる。
  - 日本語の代替フォント: 図の文字の `font-family` を CSS で、Noto Sans CJK JP・IPAPGothic・Meiryo・Yu Gothic・MS Gothic・Noto Serif CJK JP・WenQuanYi Zen Hei・`sans-serif`・`serif` へ差し替え、320 幅と 1280 幅の 2 版（計 40 構成）で、枠からの文字溢れ、viewBox 外への文字、ラベルと別のラベルやノードの重なりが 0 件だった。同じラベルの連続する 2 行は、`getBBox` の行高が 20px を超えるため計測から除外した（目視でも重ならない）。
  - 回帰: 提案中の機能は別枠にあり、目次になく、巻末の事項へ回る。比較版は変更点が先頭にあり、食い違いのある機能の対応は「確定していません」になる。`public` に比較元のコミット ID はない。320 幅は上の 4 幅に含む。
  - `public` に根拠のバッジ・節・コミット ID・パス・シンボルがなく、`internal` には根拠が折りたたみで残る。
- 見つけて直した問題（どちらも CLI の境界でテストを先に書いた）:
  1. 用語集の語に空白がある（例: `release PR`）と、その語の直後の空白が表記ゆれと判定され、`validate` が正しい文章を拒否した。判定の前に末尾の空白を除いた。
  2. 図の折返しが英数字の語を途中で割った（`Conventional` が `Con` と `ventional` になる）。語ごと次の行へ送るようにした。
- `SKILL.md` の修正: 他の言語に加えて、workflow・設定ファイル・文書の根拠も手で記録すること、`collect-evidence` がテストの名前を集めないことを足した。
- 未確認（正直な記録）: Windows 側の Chrome に入っているフォントの一覧は取得しておらず、フォントの差し替えは CSS の指定による（実際に描画されたフォントの特定は未実施）。実際のブラウザのズーム操作、実際の印刷ダイアログ、Safari・Firefox・実機、スクリーンリーダー、コントラスト比の計測、日本語フォントが全くない環境は未確認。スクリーンショットは一部の幅と図だけを目視した（全 41 枚のうち、目視したのは 1280 幅の全体・各図・ダークモードの判断図・320 幅の機能の節・200% ズームの先頭）。
- **依頼者による通読は未実施（依頼者の確認待ち）**。通読する出力は、PR #239 のブランチ先頭 `c2e14b89144c67e3d4f279f3049a1a12d764c46a`（短縮形 `c2e14b8`）の生成器で、既存のモデルから作り直したもの（図の折返しの修正 `09fb29b` とレビュー対応を含む）。依頼者は、この PR のブランチを checkout し、次のコマンドで自分で作り直せる（`<出力>` は空の directory）。

```sh
G="lib/bun/run run skills/product-guide/scripts/product-guide.ts"
M=docs/verification-assets/product-guide
$G validate $M/model.json
$G generate $M/model.json --audience internal --out <出力>
$G generate $M/model.json --audience public --out <出力>
$G validate $M/model-vs.json
$G generate $M/model-vs.json --audience internal --out <出力>
$G generate $M/model-vs.json --audience public --out <出力>
```

出力は `<出力>/50a6206a021ac7fb5b4a074435a9fe6ce89a825a-internal/index.html` と `…-public/index.html`（比較版は `…-vs-39e9d51afb30b99a16b3315230c7443569f50dea-internal` と `…-public`）に出る。作成者の手元には同じ出力を `$HOME/product-guide-acceptance-230/out-r4/`（生成器 `a614e362aa9da7a85ed3753cfe3915c1ca2f25f4` から生成。レビュー対応 3 回目の修正前の先頭で、モデルはこのレビュー対応で更新した）に置いてある。`out-r3/` はモデルの内容が違う（食い違いの通知と、版の計算規則を含む判断図がある）ため、通読には使わない。次の「2026-12-16 の実施記録」のブラウザ確認は `out-r3/` に対するもので、これは便宜上の複製にすぎず、依頼者が読む正本は上のコマンドで作り直した出力である。モデルの対象版は `50a6206` のままで、生成器だけが新しい。旧い出力 `out/`、`out-r2/`、`out-before-wrapfix/` は、この生成器より前のもので、通読の対象外（`out/` と `out-r2/` は置き換え済み）。そのまま残す（CLI は既存の出力先を上書きしない）。上の 2026-12-15 の幅・ズーム・印刷・フォントの確認は旧い出力 `out/` に対する記録で、`out-r3/` に対する再確認は次の記録にある。

- 依頼者は、リリースの流れのガイド（`out-r4/` の `public`）を読んで、次の 5 問に答えられるかを下の形式で追記する。AI は代わりに記入しない。
  1. 自分への影響: 開発者として、リリースの流れのうち自分に関係することは何か。
  2. 必要な対応: PR を出すとき、版について自分がしておくことは何か。
  3. 通常の流れ: PR を出してから、リリースが公開されるまでの順序を言えるか。
  4. 例外: docs か chore だけの変更は、変更履歴にどう扱われるか（版への影響は確認できていない事項に回る）。tag は、どの commit に付くか。
  5. 確認できていない事項: ガイドが確認できていないと示したことは何か。「分かっていること」と「分かっていないこと」を取り違えていないか。

### 実施記録: 2026-12-16（#238、#230 の受入の再実施、Windows 側の headless Chrome）

- 対象: 生成器 `c2e14b89144c67e3d4f279f3049a1a12d764c46a`（PR #239 のブランチ先頭）で、2026-12-15 の記録と同じモデル（`model.json`、`model-vs.json`）から作り直した `out-r3/`。`internal` と `public`、単独と比較版の 4 つの `index.html`。以前の `out/` と `out-r2/` は置き換え済みで、この記録の対象ではない。
- 手段: `playwright-cli` の wrapper（Windows 側の HeadlessChrome 158）と Playwright の `run-code`。wrapper は `file:` を拒否するため、127.0.0.1 の一時 HTTP サーバーから配信し、終了時に停止した。スクリプトは 2026-12-15 のもの（幅・フォント・モード）を `out-r3/` 向けに書き換えて再利用した。スクリーンショットとログは repo の外 `$HOME/product-guide-acceptance-230/shots-r3/` に置いた。
- 確認済み（4 つの出力すべて）:
  - 外部通信: 127.0.0.1 以外の要求をすべて `abort` するルートを置き、要求は `index.html` の 1 件で外部 0 件（試行も 0 件）。読込み後に offline にしても、目次の移動と図 7 件の表示は変わらない。
  - 幅 320・375・1280・1440 で、横スクロールなし。SVG の文字は viewBox と各ノードの枠に収まる（`getBBox` で計測、逸脱 0 件）。
  - 200% ズーム相当: 640 CSS px の viewport と `deviceScaleFactor` 2 で、横スクロールなし、目次は本文の前（static）。
  - ダークモード: 背景 `rgb(22, 22, 22)`、本文 `rgb(238, 238, 238)`、図の線も同色。目視で図が読める。
  - 印刷: `print` メディアを**移動後に** emulate して測った（下の注記）。794px 幅で、`internal` の折りたたみ（38 件と 40 件）はすべて展開され、図 7 件は横にはみ出さず、スクロール領域もない。画面メディアでは図 2 件が領域からはみ出してスクロールになる。A4 の PDF も 4 件出力できた（`page.pdf`）。
  - キーボード: 最初の Tab はスキップリンクで、Enter で `#main` へ移る。続く Tab は目次の順。図のスクロール領域 7 件はすべて `tabindex=0`、`role=region`、`aria-label` 付き。フォーカス枠は 3px。`internal` の「根拠を表示」は Enter で開き、Space で閉じる。
  - 日本語フォント: 図の文字の `font-family` を CSS で差し替え（Noto Sans CJK JP・IPAPGothic・Meiryo・Yu Gothic・MS Gothic・Noto Serif CJK JP・WenQuanYi Zen Hei・`sans-serif`・`serif` と既定）、4 つの出力 × 320 幅と 1280 幅 × 10 構成の計 80 構成で、枠からの文字溢れ、viewBox 外、ラベルの重なり、横スクロールが 0 件。
  - 実際に描画されたフォント（CDP の `CSS.getPlatformFontsForNode`）: 既定は Noto Sans JP（見出し・本文・図とも）。差し替えでは、Meiryo は Meiryo、Yu Gothic は Yu Gothic、MS Gothic は MS Gothic、`serif` は Yu Mincho Demibold で描画された。Noto Sans CJK JP・IPAPGothic・Noto Serif CJK JP・WenQuanYi Zen Hei と `sans-serif` は、この Windows には入っておらず、Meiryo へ落ちた。したがって上の 80 構成が実際に比べた書体は、Noto Sans JP・Meiryo・Yu Gothic・MS Gothic・Yu Mincho の 5 種で、他の差し替えは Meiryo の重複である。WSL 側の `fc-list` は Chrome のあるホストのフォントではないため使っていない。
  - 回帰: 提案中の機能は別枠にあり、目次になく、巻末に「計画中です。実装はありません。」と回る。比較版は変更点が先頭にあり、食い違いのある機能（CI の自動検査）の対応は「必要な対応は確定していません」になる。`public` に比較元のコミット ID はない。320 幅で 4 つとも横スクロールなし。
  - `public`: 根拠のバッジ、根拠の節、コミット ID、パス、シンボル、`<details>` が表示にも DOM にもない（`E\d+`、40 桁の ID、ファイルの拡張子、「根拠」で 0 件）。`internal` には根拠が折りたたみで残る。
  - 追加した内容: 先頭に注意（「コードと業務判断の食い違いが 1 件あります。…」）があり、食い違いのある機能の「必要な対応」は保留の文言になる。`public` の巻末の「確認できていない事項」には、外れた主張が機能名付きで並ぶ。
  - 実モデルに現れない 3 つの分岐（流れの印、巻末の「保留中・未確認」、範囲外の食い違い）は、`out-r3/` にはない。そこで、`model.json` を書き換えた補助モデル（`CI の自動検査` の流れの途中に推測の手順、推測の対応を足し、`scope: "out-of-scope"` の食い違いを 1 件足したもの。`validate` が通る）から、別の出力を作って確かめた（`shots-r3/var/`）。流れの途中に「ここに確認できていない手順があります。…」が出て、流れ図は出ず、巻末に「CI の自動検査: 必要な対応（保留中・未確認）」と外れた手順が並び、範囲外の食い違いは別の注意として出る。`public` と `internal`、320 幅と 1280 幅で、横スクロールと SVG の逸脱は 0 件。この補助モデルは受入の対象ではなく、`docs/verification-assets/` にも収めていない。
- 前回の記録の訂正: 2026-12-15 の印刷の確認は、`emulateMedia({ media: 'print' })` のあとに `goto` していたため、Chrome がページ移動で `print` の emulation を外し、画面メディアのまま測っていた（今回、移動後に emulate すると `matchMedia('print')` が真になることと、移動後に偽へ戻ることを確認した）。前回の印刷の記録は信頼できない。今回の測定が正しい順序で、それを正とする。ダークモード（`colorScheme`）は移動後も保たれることを背景色で確認した。
- 未確認（正直な記録）: 実際のブラウザのズーム操作は実施できていない。CDP には（ページのピンチ拡大の `Emulation.setPageScaleFactor` を除き）ブラウザのズームを変える手段がなく、`Browser.getWindowForTarget` も headless では使えなかった。代替は 640 CSS px の viewport と `deviceScaleFactor` 2 で、レイアウト幅は実ズームと同じだが、実ズームそのものではない。A4 の PDF は出力できたが、この環境に PDF のビューア・ラスタライザがなく、PDF を開いて目視していない（はみ出しの確認は `print` メディアの測定と、画面の測定による）。実際の印刷ダイアログ、Safari・Firefox・実機、スクリーンリーダー、コントラスト比の計測は未実施。Chrome は 1 種類（Windows、HeadlessChrome 158）だけ。コンソールのエラー 1 件は `/favicon.ico` の 404 で、ファイルを開いたときの通常の挙動。
- 目視したスクリーンショット: `vs-public-320.png`、`var-public-1280.png`（補助モデル）、`single-internal-dark-1280.png`、`vs-internal-print.png`（画面メディアで撮ったもので、印刷の根拠にはしない）、`crop-vs-public-top-1280.png`、`crop-var-public-ci-320.png`、`crop-var-public-tail-320.png`、`crop-internal-diagram-1280.png`。全画面の画像は縮小されて文字が読めないため、確認は主に上の切り抜きとスクリプトの数値による。ほかの幅・版の画像と、印刷メディアの画像（`print-media-*.png`）は撮ったが目視していない。
- 実施後の後始末: 一時 HTTP サーバー（2 つ）を停止し、managed の Chrome を CDP の `Browser.close` で閉じて、owner を `recover` で解放した。wrapper の `close` は、`libexec/playwright-cli-cdp-close.js` に実行権限がなく失敗する（2026-12-15 と同じ）。
- `out-r4/` との差（正直な記録）: 上の幅・ズーム・印刷・フォント・キーボード・外部通信の確認は `out-r3/` に対して行った。モデルの内容が違う `out-r4/` では再実施していない。違いは 2 点。(1) 実モデルから食い違い（CI の検査の範囲）を外したため、先頭の食い違いの通知と、CI の「必要な対応」の保留はなく、同じ節は `unconfirmed` の項目として巻末にある。(2) 判断図の結果「docs か chore」は「変更履歴に載りません。」だけになり、版が上がらないという計算規則は図から外れて、巻末の「確認できていない事項」に回った。`out-r4/` に対しては、4 つの `index.html` の生成と、`public` の走査（根拠・40 桁の ID・外部 URL・script のいずれも 0 件）だけを行った。食い違いの通知と保留は、実モデルではなくテストと補助モデル（`shots-r3/var/`）だけで確かめている。

## 非エンジニアのレビュー（人が実施・未完了）

#74 の受入条件「非エンジニアのレビューで把握できると確認され、記録されている」は、人にしか確認できない。次の手順で用意し、結果は実施者が下の形式で追記する。AI が非エンジニアの立場で代わりに記入しない。

### 再現手順

```sh
plugin_root="<このリポジトリの絶対パス>"
mkdir -p /tmp/codex
dir="$(mktemp -d /tmp/codex/product-guide.XXXXXX)"
for a in internal public; do
  "$plugin_root/lib/bun/run" run "$plugin_root/skills/product-guide/scripts/product-guide.ts" \
    generate "$plugin_root/tests/fixtures/product-guide-model.json" --audience "$a" --out "$dir"
done
```

標準出力に 2 つの `index.html` のパスが出る。レビュー担当者には、まず `public`（外部へ共有する版）だけを渡す。`internal`（根拠を辿れる版）は、根拠の見え方を確かめたい人にだけ渡す。題材は架空の備品貸出で、実在の企業・個人・機密は含まない。

### チェックリスト（レビュー担当者が記入する）

レビュー担当者は、社員としてガイドを参照しながら項目 1〜5 に答える。判断の根拠にした見出しと、迷った箇所を記録する。時間があれば項目 6〜10 も確認する。

1. 自分への影響: 「社員」として、このガイドで何が自分に関係すると分かったか。
2. 必要な対応: 備品を借りる前、返却の前に、自分がしておくことは何か。
3. 通常の流れ: 備品を借りてから返すまでの順序を言えるか。
4. 例外: 返却予定日を過ぎたとき、備品が「要確認」になったとき、付属品が足りないときはどうなるか。
5. 未確認範囲: このガイドが調べていない機能と、確認できていない事項は何か。「分かっていること」と「分かっていないこと」を取り違えていないか。
6. 提供状況: 今使える機能と、まだ使えない・開発中・提案中の機能を区別できたか。
7. 食い違い: コードと業務判断が食い違っている箇所があることに気づいたか。どう扱うべきと感じたか。
8. 目次と見出し: 目的の節へ迷わず移動できたか。今どこを読んでいるか分かったか。
9. 図: 図と文章のどちらで流れを理解したか。図が読めない・役に立たない箇所はあったか。
10. 読みやすさ: 狭い画面・拡大・印刷のうち使ったもので、読みにくい箇所はなかったか。

### 記録の形式

実施日・レビュー担当者の立場（職種のみ。個人名は書かない）・使った版（`public` / `internal`）・端末とブラウザ・回答の要点と迷った箇所・見つかった指摘と、反映したか未反映の理由。

## 実セッションの opt-in 検査

Bash・Bun 1.4.4+ と Linux、macOS、WSL2 の通常認証済み CLI で、導入済み plugin の新規セッションを検査します。先に各 CLI の管理画面・一覧と導入確認の記録で、受入対象の source SHA・version・payload hash と導入内容の一致、および実際に読み込まれる plugin root の絶対パスを確認してください。この入口は plugin の導入や更新、認証値の取得・複製を行いません。実行前後の配布物不変性と品質 suite は、上の独立した境界で確認します。

```sh
npm run test:plugin-sessions -- run --output-dir /absolute/path/outside-plugin/session-report \
  --installed-root claude=/verified/claude/plugin \
  --installed-root codex=/verified/codex/plugin \
  --installed-root agy=/verified/agy/plugin
```

`run` は実モデルを呼びます。出力先は plugin 外の未作成 directory を指定します。省略時は3 CLI × 全12 skill を実行し、欠けた CLI や inventory 取得失敗をスキップ扱いしません。`--runtime agy --skill pr-screenshots` のように範囲を絞れます（両 flag は複数指定可能）。モデルは各 CLI の通常設定を使い、各 session の上限は既定240秒、`--timeout` で変更できます。既存 session の resume、権限回避 flag、共有設定の変更は行いません。

`--installed-root RUNTIME=PATH` は runtime ごとに1件指定し、例のパスを独立した導入確認で得た値に置き換えます。`skills/` を含む plugin root を指定し、読込 event から逆算した値や cache の配置の推測は使いません。導入先の symlink と実体に別名がある場合は、導入確認で対応を確認した実読込側のパスを使います。この入力は呼出し側の確認結果であり、この CLI が source・version・hash の一致を保証するものではありません。未指定なら、他の条件が揃っても `installed_root_unconfirmed` で未確認にします。

各 case と同じ cwd で native inventory を取得し、その case の `inventory.json` に cwd と確認済み root を保存します。Codex は `plugin list --marketplace treflebonbon --json` で対象 marketplace の導入状態を取得します。Claude の対象 skill の一覧は session の init を使います。実行した case の `process.json` に正式な呼出し command と終了コード、`events.jsonl` に native event、`stderr.log` に分離した診断を保存します。CLI や inventory が不足して起動しない case は `result.json` に未確認を記録します。directory は0700、保存ファイルは0600です。`summary.json` に CLI の版と実体、session ID、実読込 path、成功・失敗・未確認を集約します。原本には tool の出力が含まれるため、共有前に資格情報や利用者内容が混ざっていないことを確認します。

```sh
npm run test:plugin-sessions -- check /absolute/path/outside-plugin/session-report/agy/pr-screenshots
```

`check` は保存済み case 内の `inventory.json` と event・process の記録を読み、モデルや native CLI を呼ばずに JSON を返します。再判定する端末の cwd・設定・導入先には依存しません。旧形式の親 directory の inventory だけを持つ証跡は未確認となり、case ごとの inventory と導入先を確認して再収集します。終了コードの手入力は不要です。`status: passed` のときだけ終了コード0を返し、失敗・未確認は1です。判定には以下をすべて要求します。

- native inventory に対象 skill があること。Claude は session の init、Codex は enabled な plugin inventory と skill の実読込、Antigravity は `/skills` の一覧で確認します。
- 記録された command が名前空間付きの正式名を明示し、resume を使っていないこと。
- CLI の終了コード0、native completion の成功、1件の session ID が揃うこと。`run` はさらに全 case の ID の重複を検査します。1件だけを再判定する `check` は、他 case の ID を照合しません。
- 確認済み root の `skills/<skill>/SKILL.md` と、その同じ directory 配下の同梱 reference・依存文書・helper source の成功読込があること。別コピーや旧 cache の同じ suffix では成功にしません。

Claude の Read は対応する tool result、Antigravity の read_file は完了時の読込結果、Codex は単独の `cat -- <絶対 path>`（または単独の `cat <絶対 path>`）の正常終了を判定します。Codex の shell 連結・変数・pipe・`sed`・出力の自己申告は読込証拠にしません。未知・途中切れの event は成功にせず、元ログを残します。

この成功は skill と同梱資源の読込に限ります。`dependencies_status` と `auxiliary_status` は `unconfirmed` として残し、第三者依存 skill の導入・補助 CLI の実行・本来の業務 workflow・App/IDE・browser の動作を成功扱いしません。prompt は検出・読込だけに限定し、Git 操作・外部書込・削除・子 agent 起動を要求しません。CLI の既存 permission profile と hooks は引き続き適用されます。

## リリース

リリースは release-please が自動で release PR を作り、人が[受入](../GLOSSARY.md)して merge する流れです。判断の経緯は [ADR-0001](adr/0001-automate-releases-with-release-please.md) にあります。

1. `main` に版へ影響する変更（`feat`、`fix`、破壊的変更）が merge（squash）されると、release-please が release PR（`chore(main): release <版>`）を作ります。版の更新と `CHANGELOG.md` の更新（初回は新規作成）が含まれます。`chore` や `docs` だけでは、release PR は作られません。
2. release PR の head で、上の「受入で確認すること」を行い、結果を [Issue #540](https://github.com/treflebonbon/dotfiles/issues/540) に記録します。
3. 受入が済んだら release PR を merge します（これがリリースです）。上記のブラウザ検査の成功後に tag `v<版>` と GitHub release が自動で作られます。

版は、1.0 になる前は `feat` と `fix` で patch、破壊的変更で minor が上がります。PR タイトルは Conventional Commits にします（`PR タイトル` workflow の `conventional-commits` が検査します）。版の場所 4 つ（`plugin.json`、`.claude-plugin/plugin.json`、`.claude-plugin/marketplace.json`、`package.json`）は release-please が更新するので、手で版を上げません。`tests/bun/package-contract.test.ts` が、4 つが一致し、`release-please-config.json` が 4 つすべてを更新対象にしていることを検査します。

release PR を作るには、リポジトリ設定「Allow GitHub Actions to create and approve pull requests」（Settings → Actions → General → Workflow permissions）が有効である必要があります。

## git hook

hook は `lefthook.yml` が定義し、`lefthook install` で入ります。hook は共有の Git dir に入るため、同じ repo の全 worktree に効きます。`shfmt`、`shellcheck`、`gitleaks`、`cog`、Bats は devShell が提供します。

| hook       | job                    | 内容                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ---------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| pre-commit | `format`               | `npm run format:check`。oxfmt が無ければ `npm ci --prefix development` を促して失敗します。新しい clone や worktree では先に導入します。                                                                                                                                                                                                                                                                                                                                                          |
| pre-commit | `shell`                | `npm run lint:sh`。`bin/**`、`lib/bun/run`、`tests/cli/git-push-topic.bats`、`.editorconfig`、`package.json` を変更したときだけ動きます。                                                                                                                                                                                                                                                                                                                                                         |
| pre-commit | `workflows`            | `.github/workflows/*.{yaml,yml}` を変更したときだけ、`pinact`（action の SHA 固定）、`actionlint`、`ghalint` を順に実行します。                                                                                                                                                                                                                                                                                                                                                                   |
| pre-commit | `gitleaks`             | staged の変更に秘密情報がないことを確認します。                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| pre-push   | `tests`                | `npm run typecheck`・`npm run test:bun` と公開 Bats（`tests/*.bats` と `tests/cli/*.bats`）と dogfood の Bats（`skills/dogfood/tests/dogfood.bats`・`dogfood-results.bats`。実 browser を起動せず、SKILL.md の契約を守る）。実測で約 3 分です。raw Codex・browser・Node の suite は含みません（前節の sandbox 依存の失敗を避けるためです）。全 suite は `npm test` で別に実行します。hook が設定する `GIT_DIR` と `GIT_PREFIX` は、テストの fixture の Git が実 repo を向くため外して実行します。 |
| commit-msg | `conventional-commits` | `cog verify` で Conventional Commits を確認します。merge commit は対象外です。                                                                                                                                                                                                                                                                                                                                                                                                                    |

## 以前の version 0.1.0 の記録

次の結果は rop だけを収録した `0.1.0` の記録です。それ以降の版の導入・呼出し・資源解決の受入証拠へ転用しません。旧 CLI session は当時の実行確認としてのみ保持します。

| 境界                                           | 旧結果                                                    |
| ---------------------------------------------- | --------------------------------------------------------- |
| Antigravity CLI 1.4.8 strict validation        | portable manifest と rop 1件を検出                        |
| Claude Code 2.1.312 official local marketplace | 一時 HOME/XDG で導入し rop inventory を確認               |
| Codex 0.165.0 official local marketplace       | 導入済み Rust reference と配布元の一致を確認              |
| Antigravity CLI 1.4.8 local install            | plugin list に rop を確認                                 |
| Claude Code / Codex / Antigravity new session  | 旧 rop 版で名前付き呼出しと Rust reference の読取りを確認 |
| Antigravity App/IDE                            | 未確認                                                    |

旧 session は既存の通常認証を runtime から利用し、資格情報を直接取得・複製・出力しませんでした。旧 report と一時実行記録は、現行の受入の source SHA ではありません。
