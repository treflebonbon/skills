import { afterAll, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "../..");

const temporaryDirectories: string[] = [];
afterAll(() => {
  for (const dir of temporaryDirectories) rmSync(dir, { recursive: true, force: true });
});
const script = resolve(root, "skills/ui-grill-with-docs/scripts/tikz-to-svg.ts");

const GOOD_SVG =
  '<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 5 5"><path d="M0 0L5 5"/></svg>';

// Stubs stand in for lualatex and pdftocairo so the contract is testable without TeX.
function setup(options: { lualatex?: string; pdftocairo?: string } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "ui-grill-tikz-"));
  temporaryDirectories.push(dir);
  const bin = join(dir, "bin");
  mkdirSync(bin);
  const stub = (name: string, body: string) => {
    writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`);
    chmodSync(join(bin, name), 0o755);
  };
  const record = join(dir, "lualatex.record");
  if (options.lualatex !== "missing")
    stub(
      "lualatex",
      options.lualatex ??
        `{ printf 'arg:%s\\n' "$@"; printf 'openin=%s\\nopenout=%s\\ncwd=%s\\n' "$openin_any" "$openout_any" "$PWD"; } > '${record}'\n: > figure.pdf`,
    );
  if (options.pdftocairo !== "missing")
    stub("pdftocairo", options.pdftocairo ?? `printf '%s\\n' '${GOOD_SVG}' > "$3"`);
  const input = join(dir, "figure.tex");
  const output = join(dir, "figure.svg");
  const tex = (body: string) => writeFileSync(input, body);
  tex("\\begin{tikzpicture}\\draw (0,0) -- (1,1);\\end{tikzpicture}");
  const exec = () => {
    const p = Bun.spawnSync([process.execPath, script, input, output], {
      env: { PATH: bin, HOME: dir },
      stderr: "pipe",
      stdout: "pipe",
    });
    return { code: p.exitCode, err: p.stderr.toString() };
  };
  return { dir, input, output, record, tex, exec };
}

test("converts_tikz_to_a_checked_svg_with_lualatex_isolation", () => {
  const t = setup();
  const result = t.exec();
  expect(result.code, result.err).toBe(0);
  expect(readFileSync(t.output, "utf8").trim()).toBe(GOOD_SVG);
  const seen = readFileSync(t.record, "utf8");
  for (const flag of ["--no-shell-escape", "-halt-on-error", "-interaction=nonstopmode"])
    expect(seen).toContain(`arg:${flag}\n`);
  // --safer makes luaotfload abort, so no font loads at all; openin_any=p breaks luaotfload too.
  expect(seen).not.toContain("arg:--safer\n");
  expect(seen).toContain("openin=r\n");
  expect(seen).toContain("openout=p\n");
  // Compiles in a dedicated directory, not next to the input.
  expect(seen).not.toContain(`cwd=${t.dir}\n`);
});

const missingTools = (err: string) =>
  err
    .split("\n")
    .filter((line) => line.startsWith("missing: "))
    .map((line) => line.slice("missing: ".length));

test("missing_lualatex_exits_2_naming_only_that_tool", () => {
  const t = setup({ lualatex: "missing" });
  const result = t.exec();
  expect(result.code).toBe(2);
  expect(missingTools(result.err)).toEqual(["lualatex"]);
  expect(existsSync(t.output)).toBe(false);
});

test("missing_pdftocairo_exits_2_naming_only_that_tool", () => {
  const t = setup({ pdftocairo: "missing" });
  const result = t.exec();
  expect(result.code).toBe(2);
  expect(missingTools(result.err)).toEqual(["pdftocairo"]);
});

test("both_tools_missing_exits_2_naming_both_so_one_install_covers_them", () => {
  const t = setup({ lualatex: "missing", pdftocairo: "missing" });
  const result = t.exec();
  expect(result.code).toBe(2);
  expect(missingTools(result.err)).toEqual(["lualatex", "pdftocairo"]);
  expect(existsSync(t.output)).toBe(false);
});

test("compile_failure_exits_1_with_the_log", () => {
  const t = setup({ lualatex: "echo '! Undefined control sequence.' ; exit 1" });
  const result = t.exec();
  expect(result.code).toBe(1);
  expect(result.err).toContain("Undefined control sequence");
  expect(existsSync(t.output)).toBe(false);
});

test("unsafe_svg_from_the_converter_exits_3_and_writes_nothing", () => {
  const t = setup({ pdftocairo: `printf '<svg><script>x</script></svg>' > "$3"` });
  const result = t.exec();
  expect(result.code).toBe(3);
  expect(result.err).toContain("script");
  expect(existsSync(t.output)).toBe(false);
});

test("file_and_lua_primitives_in_the_source_are_rejected_before_lualatex_runs", () => {
  for (const primitive of [
    "\\directlua{os.execute('id')}",
    "\\input{/etc/passwd}",
    "\\openin1=secret",
    "\\immediate\\write18{id}",
    "\\csname direct\\string lua\\endcsname{x}",
    "\\luafunction1",
    "\\luaescapestring{x}",
  ]) {
    const t = setup();
    t.tex(`\\begin{tikzpicture}${primitive}\\end{tikzpicture}`);
    const result = t.exec();
    expect(result.code, primitive).toBe(1);
    expect(result.err).toContain("forbidden");
    expect(existsSync(t.record), primitive).toBe(false);
  }
});

test("plain_tikz_commands_pass_the_source_check", () => {
  const t = setup();
  t.tex(
    "\\begin{tikzpicture}\\node (a) {入力};\\node[right=of a] (b) {出力};\\draw[->] (a) -- (b);\\end{tikzpicture}",
  );
  const result = t.exec();
  expect(result.code, result.err).toBe(0);
  expect(readFileSync(join(t.dir, "bin/../lualatex.record"), "utf8")).toContain("arg:figure.tex");
});

test("wrong_arguments_exit_1", () => {
  const p = Bun.spawnSync([process.execPath, script], { stderr: "pipe" });
  expect(p.exitCode).toBe(1);
  expect(p.stderr.toString()).toContain("usage");
});

// Real lualatex and pdftocairo: skipped where TeX is not installed (the stubs above cover the contract).
const real = Bun.which("lualatex") && Bun.which("pdftocairo");
test.skipIf(!real)(
  "real_conversion_of_a_japanese_figure_passes_the_svg_check",
  () => {
    const dir = mkdtempSync(join(tmpdir(), "ui-grill-tikz-real-"));
    temporaryDirectories.push(dir);
    const input = join(dir, "figure.tex");
    const output = join(dir, "figure.svg");
    writeFileSync(
      input,
      "\\begin{tikzpicture}[every node/.style={draw, minimum width=24mm, minimum height=9mm}]" +
        "\\node (a) {申請者};\\node[right=14mm of a] (b) {承認者};\\draw[-{Stealth}] (a) -- (b);" +
        "\\end{tikzpicture}",
    );
    const p = Bun.spawnSync([process.execPath, script, input, output], {
      env: { PATH: process.env.PATH!, HOME: process.env.HOME! },
      stderr: "pipe",
    });
    expect(p.exitCode, p.stderr.toString()).toBe(0);
    expect(readFileSync(output, "utf8")).toContain("<svg");
  },
  60_000,
);
