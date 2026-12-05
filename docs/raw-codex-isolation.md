# Raw Codex の隔離起動

`bin/codex-worktree` は、対象 repository の linked worktree から raw Codex を起動します。公開入口は `bin/devshell-env` と Bun のホスト実装を使います。入力登録、gateway、Git・ファイル返却の境界は共用の TypeScript Git context で検証します。 [ホストの起動処理](../lib/bun/raw-host.ts) [Git context](../lib/bun/git-context.ts)

## 必要な環境

- Linux または WSL2 と、rootless user/network namespace を使える kernel
- Nix flakes と、対象 worktree root の `flake.nix`
- PATH で選択できる Nix store 内の `nix`、`bash`、`cat`、Bun 1.4.4 以上、Git、Codex CLI 0.153.4 以上、GitHub CLI `gh`、bubblewrap `bwrap`、util-linux の `unshare` と `setpriv`、iproute2 の `ip`
- ホストの `/usr/bin/perl` と標準モジュール。入力 lock は Perl が取得し、Bun のホストプロセスが起動から結果返却まで FD を保持します。
- 入力登録と結果返却には `lib/bun/prepare-file-safety.ts` で明示準備した file-safety cache が必要です。準備時に導入済みの Node.js、対応する Node-API header、C compiler を使います。 `lib/bun/run run lib/bun/prepare-file-safety.ts` を同じ plugin source と信頼済みのホスト環境で実行し、別の cache を使う場合は `TREFLEBONBON_FILE_SAFETY_DIR` を手順と通常利用で揃えます。
- Linux／WSL2 のホストから直接 `devshell-env with-env --prepared` を使う場合は `bin/prepare-codex-launcher` で launcher を明示準備します。隔離内で使う `with-env` の用意は Nix 成果物で行います。 [ホスト launcher の準備](raw-codex-host-launcher.md)
- 事前ビルド済み raw launcher の正規の store path を `CODEX_RAW_LAUNCHER`、同じ Nix derivation の `sourceSha256` を `CODEX_RAW_LAUNCHER_SOURCE_SHA256` に指定します。 [利用側 flake の準備](raw-codex-launcher-proof.md#利用側-flake-と-45-への引継ぎ)
- managed Codex 設定にある 厳格な `dotfiles` permission profile と、その profile が参照する network allowlist
- Nix store 内の公開 CA bundle。`CODEX_ISOLATION_CA_BUNDLE`、`NIX_SSL_CERT_FILE`、`SSL_CERT_FILE` の順に選び、指定なし・Nix store 外は拒否します。

隔離起動の対応は Linux／WSL2 です。Nix または flake がない、必要な tool が Nix store 外から選ばれた、linked worktree の Git ownership を検証できない、repo の trust や入力登録がない場合は隔離起動前に理由を表示して停止します。

GitHub policy を登録する場合だけ Nix store の `awk` と `jq` も必要です。Context7／Serena を登録する場合は Nix store の `bunx`、`node`、`uvx` と managed Codex 設定が必要です。これらは任意の host command や環境変数を隔離へ引き継がず、固定した tool・引数・scope だけを利用します。

### 利用側 flake の更新

skills の source を完全なコミット SHA に固定し、配布先と同じ Nixpkgs で `pkgs.callPackage "${inputs.skills}/nix/raw-codex-launcher.nix" { }` を使います。たとえば `packages.${system}.rawLauncher` に公開し、初回起動前に `nix build <flake>#rawLauncher --no-link --print-out-paths` でビルドします。出力 path と、この derivation の `sourceSha256` を組にして信頼済みのホスト設定から渡します。

ホスト側の `PATH` の先頭に選択済み Nix Bash の `bin` を置き、同じ pin から Bun と namespace 用 OS ツールを供給します。`runIsolated` はそこで選択した Bash の closure をコピーし、隔離内の `/bin/bash` にリンクします。launcher は manifest の版・source・SHA-256 と外側の store の owner／mode を検証し、コピー先でも選択した closure、実行体の digest、owner／mode を照合します。

[#48](https://github.com/treflebonbon/skills/issues/48) が利用するホスト向け launcher の明示準備と起動は、[Linux／WSL2 の raw ホスト向け launcher](raw-codex-host-launcher.md) を参照してください。

ホストの `PATH` から選ばれた `python3` が Nix store に存在する場合は、従来と同じくプロジェクトコマンドから利用できます。公開 CLI とホスト処理の実行依存は Bun です。

### dotfiles 側の切り替え

先に厳格な `dotfiles` と互換用の `dotfiles-secure` を含む管理設定を同期します。固定版 0.4.4 の raw とレビュー役は、併存中も `dotfiles-secure` で起動できます。その後、新しい固定版を同期して両入口の `dotfiles` 選択を確認します。raw の旧入力登録で新規セッションを始める場合は、切り替え後に公開対象を確認して `devshell-env admit` を再実行します。保持済みセッションは再登録の前に返却してください。再登録は index が HEAD と一致する状態で行います。返却時にはセッションに保存したプロファイルの拒否規則を使います。

1. `private_dot_local/bin/executable_devshell-env` の `codex`／`admit` と、グローバル `codex-worktree` は固定版 plugin の実行ファイルを選ぶため、公開入口のパスを引き継げます。保持済み session の `return` を dotfiles の入口から使う場合は、同じ転送対象に `return` を追加します。旧版の汎用 `devshell-env` が固定版から Python module `treflebonbon_skills.devshell_environment` を import していた場合、その module は #149 で撤去済みです（TypeScript 版は `lib/bun/devshell-environment.ts`）。pin の更新前に、dotfiles 側に旧 module の import と、その存在を確認する検査（`.chezmoitemplates/local-skills-legacy.py`）が残っていないかを確認し、残っていれば新しい実装と依存の検査へ更新します。あわせて汎用側の trust、`with-env`、Claude 用の準備・hook を新しい実装へ接続し、既存の dotenv 契約を確認します。dotfiles 側の現状はこの repo からは確認していません（未確認）。検証には dotfiles 側の `tests/claude-devshell-env.bats` と `tests/legacy-skills-retirement.bats` を使います。
2. 利用側 flake でホストの Bun・Perl と Nix ツールを用意し、導入する版と同じ source から隔離用 launcher をビルドします。固定版の source で file-safety cache と、ホストの process 置換を使う場合の launcher cache を明示準備します。 [利用側での pin と launcher の準備](raw-codex-host-launcher.md#48-への引き継ぎ)
3. 上記を揃えた版に `private_dot_config/nix-devshell/skills-plugin.json` の pin を更新し、通常の plugin 同期後に `sync-skills-plugin --verify-only` で照合します。公開入口と固定版の dispatch を dotfiles 側の raw fixture で確認します。

## Trust と公開入力

trust は repository の Git common directory の physical path と inode に結び付き、同じ repository に所属する linked worktree で共有されます。公開入力登録は worktree ごとに行います。

```bash
devshell-env trust
devshell-env status
devshell-env admit --git-head FULL_COMMIT_SHA -- flake.nix flake.lock src/main.py
codex-worktree
```

`FULL_COMMIT_SHA` は確認済みの現在の full `HEAD` です。`admit` はその `HEAD` から到達可能な Git 履歴全体と、引数で列挙したファイルの内容・実行属性を公開入力として記録します。初回登録時の index は `HEAD` と一致している必要があり、入力の symlink・hardlink・特殊ファイル、登録後に変わった入力、別 repository の trust を拒否します。ファイル名による秘密判定は行わないため、公開すると決めたファイルだけを人が列挙します。`.env`、鍵、認証ファイルや、それらを含む履歴は登録しないでください。

入力登録時に managed `CODEX_HOME/config.toml` の `dotfiles` profile と network domain allowlist を確認します。この package は profile の配布・導入や実効 policy の preflight を行いません。profile は起動前の導入条件で、存在しない・形式が合わない場合は `admit` が拒否します。起動 argv から permission profile、filesystem root、追加 workspace、sandbox、approval、remote を差し替える指定も拒否します。`model_reasoning_effort` の単一指定は引き続き受け付けます。

raw の permission requirements には、snapshot workspace と Git metadata、コピー済み Nix runtime、既知の deny pattern、network allow/deny だけを投影します。raw namespace に公開されない host HOME・XDG・Codex・GitHub 設定先への read grant は投影せず、host-only write grant と未知の path grant は `admit` で拒否します。profile が許可する `/tmp/codex` は外側 tmpfs 内に作る専用 scratch で、Codex の一時作業もその配下に置きます。ホストの `/tmp/codex` は bind しません。選択 profile と `default_permissions` は `dotfiles` に固定し、requirements ファイルは隔離内で読み取り専用です。Git common dir の write は隔離側にコピーした objects・refs・config に及びます。他 worktree の checkout と worktree 固有の管理情報は snapshot に入りません。ホストへは返却処理が対象 worktree の commit・index・通常ファイルを反映します。

## 隔離と復旧

raw 起動はホストの HOME、Nix daemon、任意の継承環境変数、未登録ファイルを渡しません。専用 user・filesystem・PID・network namespace と使い捨ての Nix store を作り、登録済み snapshot と選択済み Nix tool closure だけを使用します。host Codex login は host 側の model gateway が利用し、token や認証ファイルは隔離内へコピーしません。モデル gateway は Responses API に限定され、依存取得は登録済み domain allowlist と公開 IP の gateway を通ります。GitHub は別途人が用意した topic policy がある場合だけ公開 metadata gateway を使います。

実行 state は `${XDG_STATE_HOME:-$HOME/.local/state}/devshell-env/inputs/` と `sessions/` に保存され、package checkout は書き換えません。各起動は session directory を表示します。隔離内では同じ host worktree を並行編集しないでください。終了後は commit、index、通常ファイルの結果を元へ返し、次の公開入力登録を更新します。HEAD・index・入力の競合、未登録ファイルとの衝突、失敗した初期化や gateway cleanup は返却を止め、session を復旧用に保持します。返却中の I/O 障害に対する全体 atomic rollback は保証しないため、保存された snapshot と bundle を確認してから人が復旧します。成功後の session も自動削除しません。

### 保持済み session の再返却

gateway cleanup の失敗などで返却前に止まった session は、隔離コマンドを再実行せずに返却できます。起動時に表示された session directory を確認してから、元の linked worktree で実行します。

```bash
devshell-env return --session "${XDG_STATE_HOME:-$HOME/.local/state}/devshell-env/sessions/SESSION_ID"
```

対象は起動時に表示された session directory で選びます。表示が残っていない場合は `sessions/` 配下の各 `session.json` の `root` が元の worktree と一致するものを探し、`root/` 以下の snapshot と `result/` の内容を確認します。返却できるのは、初期化を示す `result/codex-started` と、書き出しの最後に作られる `result/exit-code` が両方ある session だけです。前提は次のとおりです。

- trust と、session を作成したときの公開入力登録が変わっていないこと
- 元の worktree の branch、HEAD、index が保存時のままであること
- 登録済みファイルが変わっておらず、返却するファイルが未登録の作業ファイルと衝突しないこと
- 同じ worktree で raw 起動や別の返却が動いていないこと。起動と同じ入力 lock を取得します。

session の owner と mode、symlink の検査は起動後の返却と同じです。別 worktree の session、未完了の初期化や書き出し、上記の変化を検出すると、何も書き換えずに停止します。成功すると、commit、index、通常ファイルを返却し、次回の公開入力登録を更新します。返却済みの記録は残しません。同じ session をもう一度返却すると、最初の返却で変わった HEAD、index、ファイルを検出して拒否します。返却する変更がない session は再返却も成功しますが、何も書き換えません。

返却中の I/O 障害では、全体の rollback を保証しません。先に設置したファイルが残る場合があり、再返却では復旧できません。session 内の `root/` 以下の snapshot、`result/commits.bundle`、`result/head`、`result/index-tree` は残るので、それを確認して人が復旧します。

ホストでは Bun が公開入力・policy・gateway と結果返却を管理します。起動中は gateway の状態を同じプロセスに保持し、終了・中断時に接続と listener を閉じます。namespace の準備は `unshare` の中で Bun と `ip` を実行し、`setpriv` で継承・ambient capability を落としてから bubblewrap へ exec します。隔離内の Codex 初期化と `with-env` は、検査済み launcher が Bun を準備子として実行し、同じ PID で target へ exec します。bridge、DNS、隔離用 GitHub クライアントは Bun を使います。

隔離内では `with-env --prepared -- COMMAND [ARGS...]` で準備済み環境を再利用します。root `.env` は読みません。

## テスト

`tests/raw-codex/` へ、raw entry、devShell preparation、公開入力 snapshot、Git result transfer、gateway cleanup と protocol、MCP/GitHub opt-in、app-server handoff の既存 Bats suite を移しています。公開 CLI の fixture では、dotfiles に依存しない Git context、argv 拒否、入力 lock の競合、中断後の gateway 解放と再起動を確認します。実モデル・既存認証を使うケースは元の opt-in 条件を維持し、通常の fixture 検証は一時 repository とダミー値だけを使用します。

#45 の旧版比較は `29b7009a01204d3ede7369cc523ee408789b6e8f` を起点としました。旧 Python と同じ公開 raw 入口で、`with-env` の PID・引数の bytes・制御 TTY と foreground group・TTY 入力・継承 FD・signal の mask／ignore・終了コードを比較します。DNS は旧版と同じ UDP query と Unix socket HTTP を使い、A・AAAA・未対応 type の応答 bytes と質問数が1以外の場合の無応答を照合します。 [旧 with-env の記録](../tests/fixtures/raw-tty-python.json) · [旧 DNS の記録](../tests/fixtures/raw-dns-python.json)

#46 の TypeScript host gateway は `lib/bun/raw-gateway.ts` の `withGatewayScope` から開始します。スコープ内でサービスを開始すると、マウントに使う Unix ソケットの親ディレクトリを返します。スコープ終了時は接続とリスナーを閉じ、作業ディレクトリを削除します。公開 CLI からの起動は、このスコープで gateway を開始し、終了後に結果を返します。

`bats tests/raw-codex/host-gateway-comparison.bats` は、Linux の network namespace 内で Bun ホスト gateway の Unix HTTP、モデル SSE、TLS CONNECT、UDP DNS、GitHub の操作と topic 公開の契約を確認します。比較用の一時証明書を生成するため、PATH 上で `openssl req -addext` を実行できることが必要です。合成 auth と fake `gh`、一時 HTTPS/TCP upstream と一時 Git repository を使用し、途中の認証準備失敗からの cleanup も観測します。`lib/bun/run test tests/bun/raw-gateway.test.ts` は Linux の長い Unix ソケットパス、idle 接続の解放、cleanup 失敗時のエラー優先順位を確認します。

raw の Bats を再実行する際も、上記の launcher と Nix ツールを指定します。WSL2 x86_64 の検証では、配布用 Nixpkgs `7529d323f8f9926b38df356da2483c2a4e759d00` からビルドした `1rb2qg5r383m1sdqk33f0f0qf16sc9fm-raw-codex-launcher-1` を使用しました。選択済み Bash と隔離内の `/bin/bash` の実体、同じ PID の exec、SIGKILL 後の準備子孫の cleanup を確認しました。ネイティブ Linux arm64 の実測結果と対象 SHA は、[#45](https://github.com/treflebonbon/skills/issues/45) の実装 PR に記録します。外部 flake への配備は未確認です。
