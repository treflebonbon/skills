---
name: dogfood
description: "WebアプリやChrome MV3拡張をPlaywright runnerで検査し、ローカル証跡を報告します。--exploreで内部ブラウザー（なければplaywright-cli）による遷移・操作の探索も追加できます。実装QA向けで、コードレビュー、機能設計には使いません。"
license: MIT
allowed-tools: "AskUserQuestion Read Write Edit Grep Glob Bash(git:*) Bash(gh:*) Bash(mkdir:*) Bash(date:*) Bash(find:*) Bash(readlink:*) Bash(npm:*) Bash(node:*) Bash(xvfb-run:*) Bash(bash:*)"
metadata:
  topics: "dogfood, qa, issues, github, worktree, evidence"
  source: "treflebonbon/skills"
---

# Dogfood

Run automated inspection and report findings with local evidence. Annotation and Issue creation are independent opt-ins:

```text
Codex: $treflebonbon-skills:dogfood <URL>
Claude Code: /treflebonbon-skills:dogfood <URL>
Antigravity CLI: /dogfood <URL>

Add --annotate, --explore, --issues, or --resume <path> as needed.
```

Without `--issues`, finish with the report and findings summary, including run/evidence status and warnings. Do not invoke `gh`, require GitHub authentication, ask about Issue creation, or load Issue-only procedures. `--issues` enables candidate review and creation after the user settles the candidates; it does not approve every finding automatically. `--issues` and `--resume` are skill options, not runner arguments.

## Steps

0. Reject `--annotate` together with `--resume <path>` before preflight, worktree, report, browser, or GitHub operations. Do not silently drop either option. Likewise reject `--explore` together with `--annotate` (annotation is Playwright Dashboard only), `--resume <path>` (no runner runs and the evidence root is read-only), or `--extension` (MV3 stays on the Playwright runner) at the same point. Report every conflicting option pair in one rejection, and never drop an option silently. For an external `--resume <path>` with `--issues`, require an explicit `REPO=owner/name` before GitHub preflight; ask for the repository when missing. Never infer its destination from the caller's checkout. Without `--issues`, no repository is required.
1. `--issues` がある場合だけ、現在ロードされた `SKILL.md` の絶対ディレクトリーを `SKILL_DIR` に設定し、同梱 preflight を `REPO="${REPO:-}" bash "$SKILL_DIR/scripts/runtime-preflight.sh" --need gh-issues` で実行します。`PREFLIGHT_FAIL` なら停止します。指定された `REPO` は外部レポートの再開時も渡します。`--issues` がなければ GitHub preflight は省略します。`--issues` がない状態で `--parent` または `REPO` があれば、preflight その他の処理より前に拒否します。
2. Load only what the run needs: [dependencies.md](references/dependencies.md) when a dependency is missing or has to be installed; [worktree-setup.md](references/worktree-setup.md) to create or resume the evidence worktree; [report-parsing.md](references/report-parsing.md) before reading or appending findings; [mv3-extension.md](references/mv3-extension.md) for `--extension`; [exploration.md](references/exploration.md) only with `--explore`. Only with `--issues`: [approval-protocol.md](references/approval-protocol.md), [severity-label-mapping.md](references/severity-label-mapping.md), [issue-body-template.md](references/issue-body-template.md).
3. For a new run, resolve the required `TARGET_URL` and the local Git repository. With `--resume`, validate the existing report instead; no URL or local Git repository is required. Only with `--issues`, resolve the GitHub `REPO`, using the explicit destination for external resumed reports and otherwise defaulting to `gh repo view --json nameWithOwner`.
4. Create an isolated dogfood worktree on `dogfood/YYYY-MM-DD-<target-slug>` from local `HEAD` for a new run; no fetch or GitHub lookup is needed. With `--resume`, resolve the supplied output as the evidence root instead; reuse its dogfood worktree when present, but do not create a worktree merely to wrap an external output directory.
5. Unless `--resume <path>` is supplied, run the bundled runtime entrypoint. **If `--auth-from` is supplied, stop and report that authenticated Playwright dogfood state import is not yet supported (follow-up); never silently inspect an unauthenticated login page as if it covered the app.** Resolve the absolute directory of the `SKILL.md` loaded by the current runtime; if that path is unavailable, stop instead of guessing from the current directory or a legacy home location. With `--annotate`, first confirm that the official third-party `playwright-cli` skill is installed and load it; if it is missing, stop before preparing dependencies or opening a browser.

   ```bash
   SKILL_DIR="/absolute/path/to/the/loaded/skills/dogfood"
   SKILL_DIR="$(cd -- "$SKILL_DIR" && pwd -P)"
   OUT_ABS="$(readlink -f "$WT_DIR/$OUTPUT_DIR")"
   ARGS=(--target "$TARGET_URL" --output "$OUT_ABS")
   if [ -n "${EXTENSION_PATH:-}" ]; then
     ARGS+=(--extension "$(readlink -f "$EXTENSION_PATH")")
   fi
   if [ "${ANNOTATE:-0}" = 1 ]; then
     ARGS+=(--annotate)
   fi
   runner_status=0
   node "$SKILL_DIR/scripts/dogfood-runtime.mjs" run "${ARGS[@]}" || runner_status=$?
   if [ "$runner_status" -eq 2 ]; then
     runner_status=0
     if [[ -n "${WSL_DISTRO_NAME:-}" ]] || {
       [ -r /proc/sys/kernel/osrelease ] && grep -Eqi '(microsoft|wsl)' /proc/sys/kernel/osrelease;
     }; then
       node "$SKILL_DIR/scripts/dogfood-runtime.mjs" run "${ARGS[@]}" --headed || runner_status=$?
     else
       if ! command -v xvfb-run >/dev/null 2>&1 ||
         ! command -v Xvfb >/dev/null 2>&1 ||
         ! command -v xauth >/dev/null 2>&1; then
         printf '%s\n' \
           'WSL2以外のheaded retryには xvfb-run、Xvfb、xauth が必要です。' \
           'Ubuntu/Debian: sudo apt install xvfb xauth。macOS (Homebrew): brew install xorg-server。' >&2
         runner_status=127
       else
         xvfb-run -a node "$SKILL_DIR/scripts/dogfood-runtime.mjs" run "${ARGS[@]}" --headed || runner_status=$?
       fi
     fi
   fi
   if [ "$runner_status" -ne 0 ]; then
     printf 'Dogfood did not complete (exit %s). Report: %s\n' "$runner_status" "$OUT_ABS/report.md" >&2
     exit "$runner_status"
   fi
   ```

   helper が依存と browser を plugin の外に準備し、証跡は output の下だけに書きます（plugin 内の output は拒否）。試行ごとの結果は `attempts/<id>/`、root の `report.md` は最新結果です。上の block のとおり headed 再試行は exit 2 の一度だけで、exit 1 では停止します。

   WSL2 で Chrome の停止を確認できない起動・cleanup 失敗が起きると、所有権記録が残ります。所有権が残る間は headed 再試行をしません。`packages/wsl2-browser/bin/managed-chrome-owner` の `status` で利用者を特定し、その利用者を終了してから `recover` します（`recover` は停止を確かめて所有権を解放するだけで、Chrome も profile も消しません）。起動状態が不明なら調査のため所有権を保持します。WSL2 browser package と dogfood skill の更新は、managed session と Dashboard の停止後に一緒に行います。

   `--annotate` では、自動検査を終えてから Playwright Dashboard の入力を待つことを利用者へ通知します。Managed Dogfood Chrome の CDP endpoint に一意な Playwright CLI session を接続して視覚 annotation を集め、dogfood の所有権を解放する前に切断します。矩形と全体 feedback は finding 候補になり、空の送信から候補は作りません。annotation が失敗した場合は明示的な非ゼロ終了にしますが、report と trace は確定し、接続 browser が録画に対応する場合は video も確定します。

5b. Only with `--explore`, and only if the runner exited 0: read [exploration.md](references/exploration.md) and inspect the same `TARGET_URL` beyond its initial page with an internal browser, falling back to `playwright-cli`. Also read [report-parsing.md](references/report-parsing.md) before appending findings to the same `report.md` with `Path: explore`. If the internal browser lacks a required capability (screenshot, console errors, visited URL), do not switch browsers silently: record the gap as `Evidence status: partial` with a warning; the worst of the runner and exploration status wins. Without `--explore`, behavior is unchanged.
6. Read the run and evidence status using [report-parsing.md](references/report-parsing.md), then parse `report.md` into finding candidates. Exit 0 may include evidence warnings: display the missing artifacts and reasons before review. Failed runs stop automatic review; explicit `--resume` can review their recorded findings without rerunning the browser or treating them as completed.
7. Without `--issues`, report the findings, run/evidence status, warnings, and local report path, then finish. With `--issues` and nonempty candidates, run dedup preflight with `gh search issues` and label preflight with `gh label list`.
8. Ask for approval using [approval-protocol.md](references/approval-protocol.md). Use Keep, Skip, Edit, and Open all remaining as-is in a four-choice runtime. In a runtime limited to three choices, ask for individual versus batch review first, then use Keep, Skip, and Edit per finding.
9. Create approved issues with `gh issue create`, referencing paths relative to the resolved local evidence root (normally `dogfood-output/<session>/`). For an external resumed output, include its absolute local evidence root in the Issue source section. If `--parent #N` was explicitly supplied, append created sub-issue links to that parent. On a `gh issue create` failure, stop and print the already-created issue numbers plus rollback commands.
10. Report created, skipped, edited, and duplicate-suspect findings. Leave the worktree in place for evidence audit; never remove it automatically.

## Scope Boundary

This skill ends with the report and findings summary, or with approved Issue creation and its summary when `--issues` is supplied. Do not implement fixes, create code branches, commit application changes, push code, open implementation PRs, close issues, or run finalization inside this skill.

If the user includes a follow-on workflow, finish only the dogfood phase first, then hand off explicitly: report path and findings (plus created issue numbers and skipped/duplicate candidates with `--issues`), the current cycle number and zero-finding streak for multi-cycle requests, and any visible GitHub actions that still need user approval. Created issues enter the separate triage workflow; `triage` is a third-party skill that is not bundled here, so load its separately installed official version only when the user asks to continue, and stop at the handoff if it is unavailable. Continue into implementation only within the user's authorized follow-on scope.

For multi-cycle requests, track cycle count and zero-finding streak separately from this skill's single-cycle inspection. A single zero-finding dogfood run completes only the current cycle; never claim a "2 consecutive zero findings" stop condition unless two completed consecutive dogfood cycles both found zero Critical, High, or Medium findings (priority aliases P0-P2) after the most recent positive-finding cycle. Count only newly executed cycles whose final report has `Run status: completed` and `Evidence status: complete`, with no warnings. Evidence warnings reset the streak even when exit is 0. A run that reached only a login screen never counts, whatever its status. A cycle run with `--explore` never counts either, because the exploration path is non-deterministic. Such a cycle is skipped for counting, but its findings still count as positive findings that reset the streak. Failed, unfinished, retryable, and unknown runs also break the streak; headless/headed attempts together are one cycle, and `--resume` is review of an existing attempt, never a new cycle. If a cycle records no findings, skip follow-on implementation/finalization steps for that cycle and report the next required cycle or stop condition.

## Inputs

- `TARGET_URL`: required for a new run; not with `--resume`.
- `REPO`: `owner/name`, only with `--issues`; required for an external resumed report, otherwise the current GitHub repository.
- `--issues`: opt into GitHub dedup, label lookup, candidate approval, and Issue creation.
- `--resume <path>`: optional existing dogfood output directory containing `report.md`. The directory is a read-only evidence root. It may be an output root or an individual `attempts/<id>/` directory. Legacy/external reports without run status are reviewed as status unknown and never count toward consecutive zero-finding cycles.
- `--explore`: exploration path after the runner; incompatible with `--annotate`.
- `--annotate`: visual feedback through Playwright CLI; incompatible with `--resume`.
- `--parent #N`: parent issue; requires `--issues`. Never infer a parent.
- `--auth-from <profile|notes>`: not yet supported; stops the run.
- `--extension <path>`: unpacked MV3 Chrome extension directory. Not compatible with `--auth-from`.

## Guardrails

- Do not commit or push dogfood evidence. New runs stay under a gitignored `.worktrees/` dogfood worktree. An external resumed output stays where it is, read-only; issues identify that local root and reference evidence relative to it, never by committed URL.
- Do not add setup-repo labels. Missing severity or area labels fall back to `bug,dogfood`.
- For open-ended manual browser exploration, load the official third-party `playwright-cli` skill; do not copy its source into this plugin.
- The runner inspects only the target's initial page: it neither signs in nor navigates. Behind authentication it sees only the login screen, so "no findings" there does not mean the app is clean. Explore such a target with `--explore` (or `playwright-cli`) after signing in with throwaway credentials the target itself provides (a local demo's invitation, a test account); never reuse real credentials. In the summary, name the areas the run did not cover.
- Before clicking a control that looks destructive or irreversible (delete, revoke, send, publish), read its label and the state around it, and act only on throwaway data. Apps differ: some open a confirmation dialog (`alertdialog`), others act at once. Take a fresh snapshot after the click; an open dialog is not a no-op.

## Maintenance only

Not needed to run the skill: [verification.md](references/verification.md) (smoke and end-to-end checks), [mv3-spike.md](references/mv3-spike.md) (historical MV3 decision record).
