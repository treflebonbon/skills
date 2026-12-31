---
name: worktree-gc
description: 緊急時に repo-local worktree (.claude/worktrees / .worktrees / tmp/implement-issue/worktrees) を GC して fd/inotify 枯渇を解消する。"worktree cleanup" "fd 枯渇" "Too many open files" "worktree が溜まった" で起動。home 全体・ghq 全体の掃除を明示依頼された場合は home-wide fan-out を使う。
---

# worktree-gc

依存とOS条件、用語の補足は [DEPENDENCIES.md](DEPENDENCIES.md)。repo 単位の手順は Bash と Git 2.7 以降が必要。`--apply` の前に下の条件（fan-out は Home-wide の条件）を確かめ、満たせなければ適用しない。script はこの `SKILL.md` と同じ directory の `scripts/` にある。skill の directory を解決できない場合は場所を推測せず、適用を保留する。shell は bash 前提（zsh では変数名 `path` が `PATH` と連動する）。

## Steps

1. `git worktree list --porcelain` の先頭 record から main worktree の絶対パスを `GC_REPO` にする。linked worktree 内の `--show-toplevel` は現在の checkout を返すので使わない。`git -C "$GC_REPO" rev-parse --is-bare-repository` が `false` であることを確認し、bare repo や Git 管理情報を解決できない場合は適用せず、必要な確認事項を報告する。
2. `bash <skill-dir>/scripts/worktree-gc.sh --diagnose --repo "$GC_REPO" --roots ".claude/worktrees,.worktrees,tmp/implement-issue/worktrees" --max-report 50` を実行し、まず `summary` を読む。
3. `candidates` と主な keep 理由（`out_of_root`、`keep_dirty`、`keep_detached`、`keep_unique`、`keep_open_pr`）をユーザーに示す。明細は必要な時だけ TSV を抜粋する。
4. 適用するか、age 閾値を変えるかをユーザーに確認する（選択式の質問ツールがあれば使う）。現在の checkout が削除候補に含まれる場合は `--apply` を実行せず、稼働中の作業として報告する（単体 script にはプロセス検出がない）。
5. 承認されたら `--diagnose` を外し、同じ `--repo` / `--roots` / age 設定に `--apply` を付ける。緊急時の即時回収は `--age-days 0 --locked-age-days 0`（稼働中の agent を撃つ恐れを明示する）。
6. 実行後、`git -C "$GC_REPO" worktree list --porcelain | grep -c '^worktree '` の残数を報告する。

## 結果の読み方と制約

- 削除は `--apply` だけ。既定は dry-run で、`--diagnose` は `--apply` と併用しても診断のみ。
- `out_of_root` は scope の区分、`keep_*` は in-root / main 側の保護理由。外部 worktree（`~/workspace` 等）は診断表示のみで削除しない。
- `keep_open_pr` は open PR がある場合だけでなく、`gh` 未導入・timeout・失敗による確認不能も含む。open PR の存在を断定せず、確認不能なら照会環境を復旧して同設定で再診断する。保護ガードは無効化しない。
- 年齢の既定値は単体・fan-out とも3日。`--locked-age-days` 未指定時も同じ値を使う。
- locked は age ゲート。`--locked-age-days` 未満の locked はライブ agent とみなし保護される。
- `removed=0` でも worktree が多い場合は、roots 外、dirty、detached、unique commit、open PR の保護が考えられる。

## Home-wide fan-out（明示の依頼だけ）

`~/ghq/` の全 repo、`~/.herdr/worktrees/`、`~/orca/workspaces/` を横断するのは、ユーザーが明示的に求めたとき（例:「home 全体を掃除して」「ghq 全部まとめて worktree-gc して」）だけ。通常は上の単一 repo の手順にする。

- fan-out の preview (`--diagnose` / 既定 dry-run) と `--apply` は Bash 4.0 以降を必要とする。macOS 標準 `/bin/bash` 3.2 では動かない。path の正規化に GNU-compatible な `readlink -f` が必要で、preview の時刻確認は GNU/BSD `stat` を受け付ける。`--apply` は Linux/WSL2 専用で、読める `/proc`、GNU `stat -c`、PID の `cwd` と `/proc/self/mountinfo` の確認ができる場合に限る。macOS では preview を使い、削除は repo 単位の手順にする。 `hidepid`、一部 PID の cwd 読み取り失敗、必要な mount 情報の欠落でも適用を止め、preview と repo 単位の手順を案内する。全 repo へ適用する前に、この条件と [DEPENDENCIES.md](DEPENDENCIES.md) の fan-out の行（GNU `stat -c` を含む）を照合する。

1. `bash <skill-dir>/scripts/worktree-gc-fanout.sh --diagnose --age-days 3` を実行する（`--ghq-root` / `--herdr-root` / `--orca-root` は別パスのときだけ指定）。出力は `source(repo|dangling)\treason\tscope\tbranch\tpath\trepo` の TSV。
2. 集約した候補一覧を示す。対象 root の全件確認を求められた場合は、各 `<repo>/<worktree>` directory を別に列挙して Git の所有元・age と照合し、総数・候補数・対象外を分けて報告する（親 repo が ghq 外で生きている worktree と age 未達の dangling は TSV に出ない）。診断だけの依頼はここで完了。適用も依頼されていれば「まとめて適用するか」を 1 回だけ確認する（選択式の質問ツールがあれば使う。repo ごとの承認はしない）。
3. 承認されたら同じオプションに `--apply` を付けて実行する。
4. `fanout done removed=N` の行と、herdr / orca root 配下の残数を報告する。

保護の範囲（script が実施する）:

- 削除されるのは、各 repo の repo-local roots、信頼できる外部ルート `~/.herdr/worktrees/<repo>` と `~/orca/workspaces/<repo>`（[用語](references/glossary.md#trusted-external-root)）、age を満たす [dangling worktree](references/glossary.md#dangling-worktree) だけ。`~/ghq/` は列挙の起点で削除しない。
- 稼働中プロセスの cwd を検出すると、その repo 呼び出しや dangling 候補を丸ごと保護する。
- `--max-removals`（既定 50）は実行全体の上限（単体 script は repo 単位）。`--max-report`（既定 50）は表示行数だけの上限で、判定は全候補を使い、真の総数は標準エラーの `total_candidates=N shown=M` に出る。
- 2つの異なる ghq リポジトリが同じ basename を共有する場合、事故防止のため両方とも herdr/orca 外部rootの付与を無効化し（repo-local roots のみで継続）、標準エラーに `basename collision, external roots disabled for '<name>'` と警告する。
- ghq 配下では発見されない、別の生きたリポジトリが同じ basename の herdr/orca ディレクトリに worktree を持っている場合も同様に検出し（`git worktree list` との照合による所有権検証）、標準エラーに `foreign worktree found under a same-named external root, disabling it for '<name>' (...)` と警告して外部rootの付与を無効化する。
