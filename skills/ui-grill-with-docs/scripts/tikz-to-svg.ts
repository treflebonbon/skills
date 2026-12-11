// Converts a tikzpicture body to a checked SVG.
// Usage: tikz-to-svg.ts <figure.tex> <out.svg>   (the .tex holds only the tikzpicture)
// Exit codes: 0 converted, 1 compile or argument error, 2 lualatex or pdftocairo missing, 3 rejected SVG.
// Pass only agent-authored figures: a human's pasted text is never TeX source.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Rejected, validateSvg } from "./sheet.ts";

const PREAMBLE = String.raw`\documentclass[tikz,border=1pt]{standalone}
\usepackage{fontspec}
\usepackage{luatexja-fontspec}
\IfFontExistsTF{Noto Sans JP}{\setmainjfont{Noto Sans JP}}{}
\usetikzlibrary{arrows.meta,positioning,calc,fit,shapes.geometric,decorations.pathreplacing}
\tikzset{every picture/.style={line width=0.8pt}}
\begin{document}
`;
// File access and Lua escapes, rejected before lualatex runs. --no-shell-escape blocks os.execute and
// \write18, but nothing stops Lua file reads (--safer would, and it makes luaotfload abort), so this
// list is the real barrier for the Lua side. Figures must still be agent-authored, never pasted text.
const FORBIDDEN =
  /\\(directlua|latelua|lua[A-Za-z]*|write|immediate|openin|openout|read|input|include|usepackage|RequirePackage|scantokens|catcode|csname)(?![A-Za-z])/;

function run(command: string[], cwd: string, env: Record<string, string>) {
  return Bun.spawnSync(command, { cwd, env, stdout: "pipe", stderr: "pipe", timeout: 120_000 });
}

function main(args: string[]): number {
  if (args.length !== 2) {
    console.error("usage: tikz-to-svg.ts <figure.tex> <out.svg>");
    return 1;
  }
  // Report every missing tool at once so one install covers them all.
  const missing = ["lualatex", "pdftocairo"].filter((tool) => !Bun.which(tool));
  if (missing.length) {
    for (const tool of missing) console.error(`missing: ${tool}`);
    console.error(
      "install TeX Live (lualatex, luatexja) and poppler (pdftocairo), or write the SVG by hand",
    );
    return 2;
  }
  const body = readFileSync(args[0]!, "utf8");
  const primitive = body.match(FORBIDDEN);
  if (primitive) {
    console.error(`forbidden TeX primitive in the figure source: ${primitive[0]}`);
    return 1;
  }
  const work = mkdtempSync(join(tmpdir(), "ui-grill-tikz-"));
  try {
    writeFileSync(join(work, "figure.tex"), `${PREAMBLE}${body}\n\\end{document}\n`);
    const env = {
      PATH: process.env.PATH ?? "",
      HOME: process.env.HOME ?? work,
      // texmf.cnf: "r" only disallows opening dot files; "p" would also restrict parent directories and
      // absolute paths, but it makes luaotfload fail to load fonts. Neither limits Lua's io.open, so
      // this is not an isolation guarantee: the FORBIDDEN check above is.
      openin_any: "r",
      openout_any: "p",
      shell_escape: "f",
    };
    const tex = run(
      ["lualatex", "--no-shell-escape", "-interaction=nonstopmode", "-halt-on-error", "figure.tex"],
      work,
      env,
    );
    if (tex.exitCode !== 0) {
      console.error(
        `lualatex failed:\n${tex.stdout.toString().slice(-2000)}${tex.stderr.toString()}`,
      );
      return 1;
    }
    const cairo = run(["pdftocairo", "-svg", "figure.pdf", "figure.svg"], work, env);
    if (cairo.exitCode !== 0) {
      console.error(`pdftocairo failed:\n${cairo.stderr.toString()}`);
      return 1;
    }
    const svg = readFileSync(join(work, "figure.svg"), "utf8");
    validateSvg(svg);
    writeFileSync(args[1]!, svg);
    return 0;
  } catch (error) {
    if (error instanceof Rejected) {
      console.error(error.message);
      return error.code;
    }
    console.error(`error: ${(error as Error).message}`);
    return 1;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

process.exit(main(process.argv.slice(2)));
