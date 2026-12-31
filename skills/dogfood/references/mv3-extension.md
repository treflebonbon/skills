---

metadata:
  depends_on: "skills/dogfood/SKILL.md"
  topics: "dogfood, mv3, chrome-extension, playwright"
  source: "human"
---

# Playwright Dogfood Runner and MV3 Extension Path

Pass `--extension <path>` when the run must load an unpacked MV3 extension directory (its `manifest.json` has `"manifest_version": 3`). The run, the single headed retry and `--annotate` are as in `SKILL.md` step 5; `--annotate` attaches to the same Managed Dogfood Chrome context after the service-worker check, without launching a second browser.

The runner always verifies a `chrome-extension://` service worker and derives the extension ID from its URL. On WSL2 it connects to Windows Managed Dogfood Chrome over loopback CDP, started with `--disable-extensions-except` and `--load-extension`; no browser binary or X server is installed in WSL. `connectOverCDP` cannot reliably record video, so WSL2 CDP runs therefore omit video capture and set a 1440x1000 viewport; a `.webm` is required only for locally launched contexts. Outside WSL2 the fixed Playwright version (`references/package.json`) needs exactly one matching Chromium in `PLAYWRIGHT_BROWSERS_PATH`; none or several fails before launch. `node "$SKILL_DIR/scripts/dogfood-runtime.mjs" prepare` installs both outside the plugin.

## Headless vs headed

headless を先に実行します。runner が exit 2（headless で service worker が登録されず、実行・cleanup・report 公開の失敗がない場合）を返したときだけ、同じ output 起点の profile identity で `--headed` を一度だけ再試行します。headed でも SW が登録されない場合は Critical finding として記録し、終了します。

WSL2 の retry は headed Windows Chrome を使い、`xvfb-run` を使いません。WSL2 以外では通常の display provider で command を wrap できます。

## Evidence contract

Each attempt is under `<output>/attempts/<id>/`, and the output root's `report.md` shows the latest one; the root keeps the `.chromium-profile/` identity. Use `dogfood-output/<session>/` as the output root.

| Path | Contents |
| --- | --- |
| `report.md` | Finding candidates as `### ISSUE-NNN:` blocks (see [report-parsing.md](report-parsing.md)); MV3 runs include an Extension ID header; clean runs emit no ISSUE block |
| `screenshots/initial.png` | Full-page screenshot after navigation |
| `videos/` | Screen recording for locally launched contexts (finalized after `context.close()`); not produced by WSL2 CDP runs |
| `traces/playwright-trace.zip` | Playwright trace archive for deterministic local replay |
| `console.json` | Captured console/page errors |
| `network.json` | Captured failed requests and 5xx responses |

The runner emits findings in the `report-parsing.md` block contract so Step 5 parses them directly: console/page errors become a `Category: console` finding, failed requests and 5xx responses become a `Category: network` finding, a missing MV3 service worker becomes a `Critical` `functional` finding, and navigation failures become `High` `functional` findings. Video files are finalized only after `context.close()`; the runner enumerates them after closing and lists them under each finding's `Evidence`.

Healthy-run verification requires report, screenshot, trace, console/network data; a `.webm` is required only for locally launched contexts. Collection failures are explicitly reported: completed inspection with missing evidence returns 0 with warnings, while execution/cleanup/report failures return 1. The report retains observed findings, and Evidence includes only successfully saved files.

## Self-test (no external extension required)

```bash
node "$SKILL_DIR/scripts/dogfood-runtime.mjs" run --target about:blank --extension "$SKILL_DIR/references/fixtures/mv3-min" --output "$(readlink -m .worktrees/dogfood-mv3-smoke)"
```

## Limitations

`--auth-from` is not yet supported: the runner launches a fresh context, so it would inspect only the login screen. `SKILL.md` step 5 therefore stops. The runner does not export cookies or localStorage.
