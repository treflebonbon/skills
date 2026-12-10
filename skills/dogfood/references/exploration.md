---

metadata:
  depends_on: "skills/dogfood/SKILL.md"
  topics: "dogfood, exploration, internal-browser"
  source: "human"
---

# Exploration Path

The runner inspects only the target's initial page. The exploration path covers what it cannot: navigation, interaction, and areas behind a sign-in. It is non-deterministic, so it is opt-in (`--explore`) and never counts toward the zero-finding streak.

## Browser selection

Use the internal browser of the runtime you are running in. Decide by which tool is actually available, not by guessing the product:

1. An internal browser (Orca ADE, Claude Desktop, ChatGPT Desktop). Required capabilities: open a URL, interact with the page, take a screenshot, read console messages. Orca: follow the `orca-cli` skill's browser commands.
2. Otherwise `playwright-cli` (load the official third-party skill).
3. Neither available: stop and say so. Never fall back to an unverified browser.

Product-specific procedures are added here only after they are verified. Claude Desktop and ChatGPT Desktop are unverified, so use the capabilities above and nothing more.

An internal browser cannot load extensions. `--extension` targets stay on the Playwright runner.

## Evidence

Per visited page, collect into the existing evidence root:

- Screenshot
- Console errors
- Visited URL

Network logs and video are optional, only when the browser supports them. If a required item cannot be collected, set `Evidence status: partial` and add a warning. Do not invent evidence.

## Rules

- Append findings to the same `report.md` with `Path: explore`, using the finding block contract in [report-parsing.md](report-parsing.md).
- Sign in only with throwaway credentials the target itself provides. Follow the destructive-control guardrail in `SKILL.md`.
- In the summary, name the areas the exploration did not cover.
