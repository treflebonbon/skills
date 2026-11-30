# ホスト launcher（Linux／WSL2 と macOS）

#146 は plugin 同梱の `bin/prepare-codex-launcher` と `bin/codex-launcher` を提供します。raw の `devshell-env with-env --prepared` と、#40 で切り替えた Linux／WSL2 の `codex-reviewer` が同じ launcher を共用します。設計範囲は #131 の追補に、方式の選択と終了保証は ADR 0005 に従います。 [#146](https://github.com/treflebonbon/skills/issues/146) · [#131](https://github.com/treflebonbon/skills/issues/131) · [ADR 0005](adr/0005-linux-host-adaptive-preparation-containment.md)

## 準備と起動

```sh
plugin=/absolute/path/to/plugin
"$plugin/bin/prepare-codex-launcher"
exec "$plugin/bin/codex-launcher" /absolute/path/to/prepare.ts
```

明示準備には導入済みの `cc`、Linux の C header／library、システムの `/usr/bin/perl` と標準モジュール（`syscall.ph` を含む）が必要です。Ubuntu 24.04 では `gcc`、`libc6-dev`、`perl` を利用できます。明示準備は C source からビルドし、成果物が公開された directory を stdout に返します。成果物は `$XDG_CACHE_HOME/treflebonbon-skills/raw-codex-launcher/`、未指定時は実行ユーザーのホームの `.cache` 以下に保存します。格納先は plugin payload 外の、祖先 directory が保護された Linux filesystem に置きます。公開には `renameat2(RENAME_NOREPLACE)` が必要です。並行実行では先に公開された成果物を再検査して利用します。不完全な成果物が同じ場所にある場合は、当該成果物を利用者が退避するか、新しい private cache を選んで明示準備を実行してください。

通常起動には `/usr/bin/perl`、Bash、導入済みの Bun 1.4.4 以上と Linux の `/proc`、実行を許可した sealed memfd、pidfd が必要です。`/usr/bin/unshare` と `/usr/bin/true` で PID namespace を試し、成立しなければ `/usr/bin/systemd-run` と user manager が提供する cgroup v2 の委譲を試します。launcher は選択と理由を stderr に記録します。どちらも成立しない場合は Bun を起動する前に終了コード `69` を返します。キャッシュが欠落または不一致の場合は、明示準備を案内して終了コード `1` を返します。コンパイルとキャッシュの書き込みは明示準備に限ります。

起動入口は C 実行体と記録を検査し、ハッシュを照合した実行体を sealed memfd に固定します。その実行体が独立した Bun 検査子を監督します。Bun は source と実行体のハッシュ、環境とファイルの属性を検査し、検査した inode を監督側に返します。監督側は cache の path とその inode の対応を再照合し、同じ sealed memfd を同じ PID で `exec` します。cache は利用者が信頼する入力です。コンパイルに使用する `cc` と検査・準備に使用する `bun` は呼び出し元の信頼済み `PATH` から解決します。

`prepare.ts` は `lib/bun/run run` で受け取る引数を使い、成功時に `exec-proof-v1` frame を stdout に返して終了します。TypeScript caller では `lib/bun/raw-exec-frame.ts` の `rawArguments` と `writeExecFrame` がこの契約を実装します。raw は `PATH` で target を探す `search`、`codex-reviewer` は解決済みの実体をそのまま `exec` する `reviewer` の frame を返します。launcher は準備子孫を終了・回収してから、frame の argv と環境差分で target を `exec` します。呼び出し元は `exec` で入口へ制御を渡し、継承させる FD と lock の保持期間を指定します。

## macOS 15（arm64）

`codex-reviewer` は macOS でも同じ `bin/prepare-codex-launcher` と `bin/codex-launcher` を使います。終了保証は Linux／WSL2 と異なり、準備子の process group までです（[ADR 0008](adr/0008-macos-process-group-containment.md)）。

- 準備は導入済みの `cc` で `tests/fixtures/bun-exec-darwin-launcher.c`（Linux と共用する `bun-exec-launcher.c` を取り込む）をビルドし、cache に Mach-O 実行体と記録を置きます。cache の置き場、本人所有・mode 0700、祖先 directory の保護は Linux と同じです。`renameat2` がないので、完成した artifact directory を 1 回の `rename` で公開します。公開済みの generation は空でないため、並行した prepare は先に公開された方を再検査して使い、途中までの generation は残りません。
- 起動は `/usr/bin/perl` が cache の実行体の digest・所有者・mode・Mach-O の種類を検査し、path で `exec` します。macOS には sealed memfd がないので、検査から `exec` までの間の差し替えは防げません。cache は利用者が信頼する入力として扱います。
- 準備子は guardian が作る専用の process group で動きます。launcher が中断（SIGINT・SIGTERM・SIGHUP）を受けるか単独で SIGKILL されると、guardian がその group を終了します。`setsid` などで group を離脱した子孫は終了を保証しません。PID namespace・cgroup は使わず、Linux の方式選択と終了コード `69` もありません。
- 検証は `lib/bun/run test tests/bun/codex-reviewer.test.ts` を macOS arm64 で実行します。準備済み launcher を通した入口、SIGINT と launcher 単独の SIGKILL での group の終了を測ります。Linux 向けの離脱子孫と pidfd の5秒テスト（`raw-host-launcher.test.ts`）は macOS では実行せず、skip と扱います。成功の証拠にはしません。

## #48 への引き継ぎ

利用側 flake では、plugin と外部 caller が同じ repository revision の payload を参照するように pin を更新します。`treflebonbon/dotfiles` では `private_dot_config/nix-devshell/skills-plugin.json` の `rev` と `nar_hash` がこの pin です。グローバル `codex-worktree` と `devshell-env` は固定 source を選択するので、その source を準備にも使います。

ホスト側のセットアップで `bin/prepare-codex-launcher` を実行し、ホストの `devshell-env with-env --prepared` は `bin/codex-launcher` へ `exec` します。raw の起動・gateway・結果返却は、Bun の同一ホストプロセスが管理します。`cc` と C header／library は準備用の環境に置き、`perl`、Bash、Bun と選択方式の依存はホストの実行環境に揃えます。隔離内の成果物は同じ pin の `nix/raw-codex-launcher.nix` からビルドし、#45 の契約で選択します。公開入口の統合と Git・ファイル返却は #48 で検証します。 [#45 の Nix 配布契約](raw-codex-launcher-proof.md#利用側-flake-と-45-への引継ぎ) · [#48](https://github.com/treflebonbon/skills/issues/48)

## 製品の検証

次のテストを準備と通常起動が実行されるホストで、非 root ユーザーとして実行します。`TMPDIR` は本人が書き込める、Unix domain socket を作成できる絶対 path にしてください。

```sh
RAW_HOST_LAUNCHER_CONTAINMENT=namespace lib/bun/run test tests/bun/raw-host-launcher.test.ts
RAW_HOST_LAUNCHER_CONTAINMENT=cgroup lib/bun/run test tests/bun/raw-host-launcher.test.ts
```

ホストに合った1行を選びます。拒否を期待する環境では `RAW_HOST_LAUNCHER_CONTAINMENT=refused` を指定します。テストは準備コマンドから実際の起動入口を通って合成 target に至ります。旧 corpus の PID、TTY、FD、signal、argv／env、終了状態と、入口と target の `ARG_MAX` および frame 上限を照合します。Bun 検査中と準備中の中断は、入口だけにシグナルを送る直前から、準備子と離脱した子孫の両方の pidfd が終了を通知するまでを単調時計で測ります。SIGTERM を block／ignore する場合と無応答を含め、各方式で12通りを確認します。 [#121 の方式実証](linux-host-adaptive-proof-plan.md#結果)

### 2026-11-27 の製品検証結果

対象版 `0f22d24d7e0a7a4c3154545fb3910c49b60d55ef` の Git archive を、両方の Ubuntu ゲストで SHA-256 `b33c5d62655ab1dfd226cefeedd6d2f87aae258fd1ed391cc088a10f9db5ae3f` と照合して実行しました。WSL2 は同じコミットの task worktree から実行しました。

| 環境                                                                 | 選択された方式 | 製品テスト | 12通りの中断で観測した最大時間 |
| -------------------------------------------------------------------- | -------------- | ---------- | ------------------------------ |
| WSL2 x64、Ubuntu 24.04.4、kernel `6.18.58.1-microsoft-standard-WSL2` | PID namespace  | 9件合格    | 5.353 ms                       |
| Ubuntu 24.04.5 x64、kernel `6.8.0-147-generic`、QEMU/KVM             | cgroup v2      | 9件合格    | 3.365 ms                       |
| Ubuntu 24.04.5 arm64、kernel `6.8.0-147-generic`、QEMU/TCG           | cgroup v2      | 9件合格    | 61.028 ms                      |

すべて Bun 1.4.4 を使用しました。Ubuntu は署名を照合した 20261017 の cloud image と GCC 13.3.0、WSL2 は GCC 15.3.0 を使用しました。両 Ubuntu ゲストでは AppArmor の `apparmor_restrict_unprivileged_userns=1` の下で PID namespace の試行が拒否されました。`Linger=yes` で用意した user manager が cgroup v2 を委譲し、製品は cgroup 経路を選びました。arm64 の時間は TCG ゲストで観測した値です。 [Ubuntu cloud image](https://cloud-images.ubuntu.com/noble/current/) · [Bun 1.4.4](https://github.com/oven-sh/bun/releases/tag/bun-v1.4.4)

起動系は各環境で10件を登録し、拒否専用の1件をスキップしました。測定した全中断で、準備子と離脱した子孫の終了を5秒以内に観測し、target は起動しませんでした。

両 Ubuntu ゲストで user manager の接続変数 `XDG_RUNTIME_DIR` と `DBUS_SESSION_BUS_ADDRESS` を外した対照も実行し、拒否系の4件が合格しました。launcher は `69` を返し、Bun と target の起動記録はありませんでした。起動系専用の6件はスキップしました。
