// product-guide CLI: validate (モデル検証) と generate (単体 HTML 生成)。Bun と標準 API のみ。
import { mkdirSync, readFileSync, rmSync, rmdirSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import dagre from "../vendor/dagre.esm.js"; // 同梱 bundle。node_modules には依存しない（references/dependencies.md）
import {
  PROPOSALS,
  isConfirmed,
  strongestEvidence,
  validateCore,
  type Proposal,
} from "../core/core.mjs"; // 共通コア（references/core.md）

// 区分の定義表（表示ラベル）。根拠区分の語彙は共通コア（core/core.mjs の EVIDENCE_KINDS）と同じ。区分を足すときは両方を直す。
const KIND_LABEL = {
  "code-verified": "コードで確認",
  "approved-decision": "承認済み判断",
  inferred: "推測",
  unverified: "未確認",
} as const;
const AVAIL_LABEL = {
  available: "利用可能",
  "in-development": "開発中",
  proposed: "提案",
  unknown: "不明",
} as const;
const STATUS_LABEL = {
  added: "追加",
  changed: "変更",
  removed: "削除",
  unchanged: "変更なし",
} as const;
const AUDIENCES = ["internal", "public"] as const;
type Kind = keyof typeof KIND_LABEL;
type Availability = keyof typeof AVAIL_LABEL;
type Status = keyof typeof STATUS_LABEL;
type Audience = (typeof AUDIENCES)[number];
const FORMATS = ["wiki", "document"] as const;
type Format = (typeof FORMATS)[number];
type Side = "target" | "baseline";
const COMMIT = /^[0-9a-f]{40}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
// 形式だけでなく、実在する日付か（2026-13-45 や 2026-02-29 を拒否する）。Date で往復して一致を確かめる。
const isDate = (s: string) => {
  if (!DATE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

// 文書規則（references/writing-rules.md）の閾値。ここだけを変える。
const WRITING = {
  versions: ["1", "2"], // 2 は 1 に、図のキャプションと冒頭の要点（見た目の規則）を加えたもの
  maxOverview: 3,
  maxSentence: 60,
  vague: ["適宜", "など", "場合がある", "基本的に"],
};
const SEP = "[\\s・･\\-ー_]*"; // 表記ゆれとして無視する区切り

// 全角を 1、半角（ASCII・半角カナ）を 0.5 と数える。
const width = (s: string) =>
  [...s].reduce((n, c) => {
    const x = c.codePointAt(0) ?? 0;
    return n + (x <= 0x7f || (x >= 0xff61 && x <= 0xff9f) ? 0.5 : 1);
  }, 0);
// 全体を NFKC に正規化し、正規化後の各位置が原文のどこに当たるかも返す。
// 濁点・半濁点（半角の ﾞ ﾟ や結合文字）は直前の文字と合成されるため、1 文字ずつではなくひとまとまりで正規化する。
function normalized(s: string): { norm: string; at: [number, number][] } {
  let norm = "";
  const at: [number, number][] = [];
  for (const m of s.matchAll(/[\s\S][\u3099\u309a\uff9e\uff9f\p{M}]*/gu)) {
    const n = m[0].normalize("NFKC");
    for (let k = 0; k < n.length; k++) at.push([m.index, m.index + m[0].length]);
    norm += n;
  }
  return { norm, at };
}
const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// 執筆した文章 1 件を検査して違反の文言を返す。fixed は操作名と用語集の語（原文のまま固定）。
const PICTURE =
  /\p{Emoji_Presentation}|[\u{1F000}-\u{1FAFF}\u{2300}-\u{23FF}\u{2600}-\u{27BF}\u{2B50}\u{2B55}\u{25A0}-\u{25FF}\u{FE0F}\u{2500}-\u{257F}]|([-=_*#+~|/\\<>])\1{3,}/u;
// 括弧・引用符・識別子の中身は画面の原文として除外する（中の句点でも文を分けない）。
// 括弧は入れ子でも対応を取り、最も内側から順に外へ取り除く。閉じていない括弧はそのまま残す。
function unquoted(text: string): string {
  let prose = text.replace(/`[^`]*`/g, "").replace(/"[^"]*"/g, "");
  for (let prev = ""; prev !== prose;) {
    prev = prose;
    prose = prose.replace(
      /「[^「『（(“」』）)”]*」|『[^「『（(“」』）)”]*』|（[^「『（(“」』）)”]*）|\([^「『（(“」』）)”]*\)|“[^「『（(“」』）)”]*”/g,
      "",
    );
  }
  return prose;
}
function checkProse(text: string, fixed: string[]): string[] {
  const out: string[] = [];
  const prose = unquoted(text);
  const ordered = [...fixed].sort((a, b) => b.length - a.length);
  // 操作名と用語集の語は、長さ・曖昧語の検査の前に取り除く（writing-rules.md）。
  const rest = ordered.reduce((t, f) => t.split(f).join(""), prose);
  for (const sentence of rest.split(/[。！？!?\n]/)) {
    const len = width(sentence.trim());
    if (len > WRITING.maxSentence)
      out.push(`1 文が ${len} 字です（${WRITING.maxSentence} 字以内）`);
  }
  for (const w of WRITING.vague) if (rest.includes(w)) out.push(`曖昧語「${w}」があります`);
  const { norm, at } = normalized(prose);
  const ascii = /[A-Za-z0-9]/;
  for (const f of ordered) {
    const key = normalized(f).norm.replace(new RegExp(SEP, "g"), "");
    if (!key) continue;
    // 語の両端が英数字なら、別の英単語の途中（paid の id など）には一致させない。
    // 末尾は長音「ー」だけを語の一部として取り込む（区切りの「・」「-」は次の語との境目）。
    const before = ascii.test(key[0]) ? "(?<![A-Za-z0-9])" : "";
    const after = ascii.test(key.at(-1)!) ? "(?![A-Za-z0-9])" : "";
    const re = new RegExp(before + [...key].map(escRe).join(SEP) + "ー*" + after, "giu");
    // 原文にそのまま現れる範囲（--help の先頭の -- を含む）は、区切りを除いた key の部分一致を表記ゆれにしない。
    const exact: [number, number][] = [];
    for (let i = prose.indexOf(f); i >= 0; i = prose.indexOf(f, i + 1))
      exact.push([i, i + f.length]);
    for (const m of norm.matchAll(re)) {
      const from = at[m.index][0];
      const to = at[m.index + m[0].length - 1][1];
      const got = prose.slice(from, to);
      if (got !== f && !exact.some(([a, b]) => a <= from && to <= b))
        out.push(`表記ゆれ「${got}」は「${f}」に統一します`);
    }
  }
  return out;
}

type Json = unknown;
type Rec = Record<string, unknown>;
type Claim = { text: string; evidence: string[]; group?: string[] };
type Evidence = {
  id: string;
  kind: Kind;
  version: Side;
  commit?: string;
  path?: string;
  symbol?: string;
  note?: string;
};
type Transition = {
  from: string;
  to: string;
  operation: string;
  evidence: string[];
};
type States = { initial: string; names: string[]; transitions: Transition[] };
// 判断図（decision）。質問と選択肢の木。上限は validate の段階で検査する。
const DECISION = { maxNodes: 20, maxDepth: 6, maxOptions: 5 };
type DecisionNode = {
  id: string;
  question?: Claim;
  result?: Claim;
  options: { label: string; next: string }[];
};
type Decision = { start: string; nodes: DecisionNode[] };
type Feature = {
  name: string;
  states?: States;
  availability: Availability;
  purpose: string;
  operations: string[];
  flow: Claim[];
  conditions: Claim[];
  exceptions: Claim[];
  constraints: Claim[];
  actions: Claim[];
  decision?: Decision;
  flowCaption?: string;
  statesCaption?: string;
  decisionCaption?: string;
  proposal?: Proposal; // 提案区分。省略すると、提供状況が proposed なら提案、それ以外は現行
  // document 形式の機能一覧の列。wiki は使わない。
  id?: string;
  category?: string;
  audience?: string;
};
// 代表例。document の受入条件になる（承認済み判断かコードで確認した根拠を引くものだけ）。wiki は使わない。
type Example = { id: string; feature: string; title: string; expected: string; evidence: string[] };
type Change = {
  feature: string;
  status: Status;
  who: string;
  summary: string;
  action: string;
  evidence: string[];
};
type Release = { commit: string; versionName?: string; confirmedOn: string };
type Model = {
  title: string;
  summary: string;
  target: Release;
  baseline?: Release;
  changes: Change[];
  scope: { investigated: string[]; notInvestigated: string[] };
  evidence: Evidence[];
  glossary: { term: string; meaning: string }[];
  unconfirmed: string[];
  conflicts: {
    summary: string;
    feature?: string;
    scope?: "out-of-scope";
    code: Claim;
    decision: Claim;
  }[];
  features: Feature[];
  writingRules?: string;
  stories?: Story[];
  storiesCaption?: string;
  overview: string[];
  examples: Example[];
};
// 誰が・何のために・どの機能を使うか。複数の機能にまたがるため、ガイド全体で持つ。
type Story = { who: string; purpose: string; features: string[]; evidence: string[] };
const MAX_STORIES = 20;
const MAX_STORY_FEATURES = 5;

// 機能 ID。書かなければ、現行の機能の並びの位置から F-001 の形で付ける。
const featureId = (f: { id?: string }, indexInCurrent: number) =>
  f.id ?? `F-${String(indexInCurrent + 1).padStart(3, "0")}`;

// ---- 共通コア ----
// wiki のモデルから共通コアを作る。wiki の出力は、このコアの機能と用語から作る。引数は検証済みのモデルだけ（根拠 ID が引けることを前提にする）。
// 機能の根拠区分は、引用する根拠のうち最も強いもの。用語集は承認済みの出典（GLOSSARY.md）に従うので approved-decision。
// 業務ルールと代表例は、wiki のモデルにまだないので空（document が使う。references/core.md）。
function toCore(m: Pick<Model, "features" | "glossary" | "evidence" | "examples">) {
  const kindOf = new Map(m.evidence.map((e) => [e.id, e.kind]));
  const cited = (f: Feature) =>
    [
      ...[f.flow, f.conditions, f.exceptions, f.constraints, f.actions].flatMap((cs) =>
        cs.flatMap((c) => c.evidence),
      ),
      ...(f.states?.transitions.flatMap((t) => t.evidence) ?? []),
      ...(f.decision?.nodes.flatMap((n) => (n.question ?? n.result)!.evidence) ?? []),
    ].map((id) => kindOf.get(id)!);
  const features = m.features.map((f) => ({
    ...f,
    evidenceKind: strongestEvidence(cited(f)),
    proposal: f.proposal ?? (f.availability === "proposed" ? "proposed" : ("current" as const)),
  }));
  return {
    features,
    rules: [],
    examples: m.examples.map((x) => ({
      ...x,
      evidenceKind: strongestEvidence(x.evidence.map((id) => kindOf.get(id)!)),
      proposal: features.find((f) => f.name === x.feature)!.proposal,
    })),
    terms: m.glossary.map((g) => ({
      ...g,
      evidenceKind: "approved-decision" as const,
      proposal: "current" as const,
    })),
  };
}

// ---- 検証 ----
function validate(input: Json): {
  errors: string[];
  warnings?: string[];
  model?: Model;
} {
  const errors: string[] = [];
  const err = (path: string, msg: string) => {
    errors.push(`${path}: ${msg}`);
  };
  const isObj = (v: Json): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);
  const obj = (v: Json, path: string, keys: string[], required: string[]): Rec | undefined => {
    if (!isObj(v)) {
      err(path, "オブジェクトである必要があります");
      return undefined;
    }
    for (const k of Object.keys(v))
      if (!keys.includes(k)) err(`${path}.${k}`, "未対応の項目です（無視せず拒否します）");
    for (const k of required) if (!(k in v)) err(`${path}.${k}`, "必須です");
    return v;
  };
  const str = (v: Json, path: string, optional = false): string => {
    if (optional && v === undefined) return "";
    if (typeof v !== "string" || v.trim() === "") {
      err(path, "空でない文字列が必要です");
      return "";
    }
    return v;
  };
  const arr = (v: Json, path: string, optional = false): Json[] => {
    if (optional && v === undefined) return [];
    if (!Array.isArray(v)) {
      err(path, "配列である必要があります");
      return [];
    }
    return v;
  };
  const strs = (v: Json, path: string, optional = false) =>
    arr(v, path, optional).map((x, i) => str(x, `${path}[${i}]`));
  // 定義表のキーであることを確かめる。外れたら誤りを記録する（その場合 model は返らないので、型は表のキーとして扱う）。
  const pick = <T extends string>(
    table: Record<T, string>,
    v: string,
    path: string,
    what: string,
  ) => {
    if (v && !Object.hasOwn(table, v))
      err(path, `${what}は ${Object.keys(table).join(" / ")} のいずれかです`);
    return v as T;
  };

  const root = obj(
    input,
    "model",
    [
      "title",
      "summary",
      "target",
      "baseline",
      "changes",
      "scope",
      "evidence",
      "glossary",
      "unconfirmed",
      "conflicts",
      "features",
      "writingRules",
      "stories",
      "storiesCaption",
      "overview",
      "examples",
    ],
    ["title", "summary", "target", "scope", "evidence", "features"],
  );
  if (!root) return { errors };
  const title = str(root.title, "model.title");
  const summary = str(root.summary, "model.summary");

  // 対象版・比較元に共通の「コミット ID + 確認日 + 版名」の検証。
  const release = (v: Json, path: string, label: string): Release => {
    const fields =
      obj(v, path, ["commit", "versionName", "confirmedOn"], ["commit", "confirmedOn"]) ?? {};
    const commit = str(fields.commit, `${path}.commit`);
    if (commit && !COMMIT.test(commit))
      err(`${path}.commit`, `${label}は 40 桁の小文字 16 進のコミット ID である必要があります`);
    const confirmedOn = str(fields.confirmedOn, `${path}.confirmedOn`);
    if (confirmedOn && !isDate(confirmedOn))
      err(`${path}.confirmedOn`, "実在する日付の YYYY-MM-DD 形式である必要があります");
    const versionName = str(fields.versionName, `${path}.versionName`, true) || undefined;
    return { commit, versionName, confirmedOn };
  };

  const target = release(root.target, "model.target", "対象版");
  let baseline: Release | undefined;
  if (root.baseline !== undefined) {
    baseline = release(root.baseline, "model.baseline", "比較元");
    if (baseline.commit && baseline.commit === target.commit)
      err("model.baseline.commit", "比較元が対象版と同じです");
  }

  const scopeIn =
    obj(root.scope, "model.scope", ["investigated", "notInvestigated"], ["investigated"]) ?? {};
  const scope = {
    investigated: strs(scopeIn.investigated, "model.scope.investigated"),
    notInvestigated: strs(scopeIn.notInvestigated, "model.scope.notInvestigated", true),
  };

  const evidence: Evidence[] = [];
  const kindById = new Map<string, Kind>();
  const sideById = new Map<string, Side>();
  // 対象版の主張が引ける根拠は、対象版のものだけ。
  const targetOnly = (ids: string[], path: string) => {
    for (const id of ids)
      if (sideById.has(id) && sideById.get(id) !== "target")
        err(path, `根拠 "${id}" は比較元のものです。対象版の主張には使えません`);
  };
  arr(root.evidence, "model.evidence").forEach((v, i) => {
    const p = `model.evidence[${i}]`;
    const item = obj(
      v,
      p,
      ["id", "kind", "version", "commit", "path", "symbol", "note"],
      ["id", "kind"],
    );
    if (!item) return;
    const id = str(item.id, `${p}.id`);
    if (item.version !== undefined && item.version !== "target" && item.version !== "baseline")
      err(`${p}.version`, "根拠の版は target / baseline のいずれかです");
    const side: Side = item.version === "baseline" ? "baseline" : "target";
    if (side === "baseline" && !baseline)
      err(`${p}.version`, "baseline の根拠には model.baseline が必要です");
    const kind = pick(KIND_LABEL, str(item.kind, `${p}.kind`), `${p}.kind`, "根拠区分");
    if (id && kindById.has(id)) err(`${p}.id`, `根拠 ID "${id}" が重複しています`);
    kindById.set(id, kind);
    sideById.set(id, side);
    const commit = str(item.commit, `${p}.commit`, true);
    if (commit && !COMMIT.test(commit))
      err(`${p}.commit`, "40 桁の小文字 16 進のコミット ID である必要があります");
    if (kind === "code-verified" && !commit)
      err(`${p}.commit`, "code-verified の根拠にはコミット ID が必要です");
    if (kind === "code-verified" && !item.path)
      err(`${p}.path`, "code-verified の根拠にはファイルパスが必要です");
    const expected = side === "baseline" ? baseline?.commit : target.commit;
    if (commit && expected && commit !== expected)
      err(
        `${p}.commit`,
        side === "baseline" ? "根拠の版が比較元と一致しません" : "根拠の版が対象版と一致しません",
      );
    evidence.push({
      id,
      kind,
      version: side,
      commit: commit || undefined,
      path: str(item.path, `${p}.path`, true) || undefined,
      symbol: str(item.symbol, `${p}.symbol`, true) || undefined,
      note: str(item.note, `${p}.note`, true) || undefined,
    });
  });

  // 主張・変更点が参照する根拠 ID の共通検証（1 件以上、存在すること）。
  const evidenceRefs = (v: Json, p: string): string[] => {
    const ids = strs(v, p);
    if (Array.isArray(v) && ids.length === 0) err(p, "根拠を 1 件以上参照する必要があります");
    for (const id of ids)
      if (id && !kindById.has(id)) err(p, `存在しない根拠 "${id}" を参照しています`);
    return ids;
  };

  const claim = (v: Json, p: string, grouped = false): Claim => {
    const fields =
      obj(v, p, grouped ? ["text", "evidence", "group"] : ["text", "evidence"], [
        "text",
        "evidence",
      ]) ?? {};
    let group: string[] | undefined;
    if (fields.group !== undefined) {
      group = strs(fields.group, `${p}.group`);
      if (Array.isArray(fields.group) && group.length === 0)
        err(`${p}.group`, "業務区分は 1 段以上の文字列の配列である必要があります");
    }
    const ids = evidenceRefs(fields.evidence, `${p}.evidence`);
    targetOnly(ids, `${p}.evidence`);
    return {
      text: str(fields.text, `${p}.text`),
      evidence: ids,
      ...(group ? { group } : {}),
    };
  };
  const claims = (v: Json, p: string, optional = true, grouped = false) =>
    arr(v, p, optional).map((x, i) => claim(x, `${p}[${i}]`, grouped));

  // 状態遷移図の states。状態名の重複・未定義の状態・初期状態・規模を、生成の前に拒否する。
  const statesModel = (v: Json, p: string): States => {
    const f =
      obj(v, p, ["initial", "names", "transitions"], ["initial", "names", "transitions"]) ?? {};
    const names = strs(f.names, `${p}.names`);
    const known = new Set<string>();
    names.forEach((n, i) => {
      if (n && known.has(n)) err(`${p}.names[${i}]`, `状態名「${n}」が重複しています`);
      known.add(n);
    });
    if (names.length > MAX_DIAGRAM_NODES)
      err(`${p}.names`, `規模の上限を超えています（状態は ${MAX_DIAGRAM_NODES} 個まで）`);
    const initial = str(f.initial, `${p}.initial`);
    if (initial && !known.has(initial))
      err(`${p}.initial`, `初期状態「${initial}」は未定義の状態です`);
    const list = arr(f.transitions, `${p}.transitions`);
    if (Array.isArray(f.transitions) && list.length === 0)
      err(`${p}.transitions`, "遷移が 1 件以上必要です");
    if (list.length > MAX_DIAGRAM_EDGES)
      err(`${p}.transitions`, `規模の上限を超えています（遷移は ${MAX_DIAGRAM_EDGES} 件まで）`);
    const transitions = list.map((x, i): Transition => {
      const q = `${p}.transitions[${i}]`;
      const t =
        obj(
          x,
          q,
          ["from", "to", "operation", "evidence"],
          ["from", "to", "operation", "evidence"],
        ) ?? {};
      const [from, to] = [str(t.from, `${q}.from`), str(t.to, `${q}.to`)];
      for (const [k, n] of [
        ["from", from],
        ["to", to],
      ])
        if (n && !known.has(n)) err(`${q}.${k}`, `状態「${n}」は未定義の状態です`);
      const ids = evidenceRefs(t.evidence, `${q}.evidence`);
      targetOnly(ids, `${q}.evidence`);
      return {
        from,
        to,
        operation: str(t.operation, `${q}.operation`),
        evidence: ids,
      };
    });
    return { initial, names, transitions };
  };

  const glossary = arr(root.glossary, "model.glossary", true).map((v, i) => {
    const p = `model.glossary[${i}]`;
    const entry = obj(v, p, ["term", "meaning"], ["term", "meaning"]) ?? {};
    return {
      term: str(entry.term, `${p}.term`),
      meaning: str(entry.meaning, `${p}.meaning`),
    };
  });
  const unconfirmed = strs(root.unconfirmed, "model.unconfirmed", true);
  const overview = strs(root.overview, "model.overview", true);
  if (overview.length > WRITING.maxOverview)
    err(
      "model.overview",
      `冒頭の要点は ${WRITING.maxOverview} 行までです（${overview.length} 行）`,
    );
  const storiesCaption =
    root.storiesCaption === undefined
      ? undefined
      : str(root.storiesCaption, "model.storiesCaption");
  const conflicts = arr(root.conflicts, "model.conflicts", true).map((v, i) => {
    const p = `model.conflicts[${i}]`;
    const entry =
      obj(
        v,
        p,
        ["summary", "feature", "scope", "code", "decision"],
        ["summary", "code", "decision"],
      ) ?? {};
    const code = claim(entry.code, `${p}.code`);
    const decision = claim(entry.decision, `${p}.decision`);
    if (!code.evidence.some((id) => kindById.get(id) === "code-verified"))
      err(`${p}.code`, "コード側の主張には code-verified の根拠が必要です");
    if (!decision.evidence.some((id) => kindById.get(id) === "approved-decision"))
      err(`${p}.decision`, "業務判断側の主張には approved-decision の根拠が必要です");
    const feature = entry.feature === undefined ? undefined : str(entry.feature, `${p}.feature`);
    if (entry.scope !== undefined && entry.scope !== "out-of-scope")
      err(`${p}.scope`, `"out-of-scope" だけを指定できます`);
    if (entry.scope !== undefined && feature)
      err(
        `${p}.scope`,
        "feature と同時には指定できません（対象外の食い違いには feature を書かない）",
      );
    return {
      summary: str(entry.summary, `${p}.summary`),
      ...(feature ? { feature } : {}),
      ...(entry.scope === "out-of-scope" ? { scope: "out-of-scope" as const } : {}),
      code,
      decision,
    };
  });

  const SIDE_LABEL: Record<Side, string> = {
    target: "対象版",
    baseline: "比較元",
  };
  const needs: Partial<Record<Status, Side[]>> = {
    added: ["target"],
    removed: ["baseline"],
    changed: ["target", "baseline"],
  };
  const changes = arr(root.changes, "model.changes", true).map((v, i): Change => {
    const p = `model.changes[${i}]`;
    const keys = ["feature", "status", "who", "summary", "action", "evidence"];
    const entry = obj(v, p, keys, keys) ?? {};
    const status = pick(
      STATUS_LABEL,
      str(entry.status, `${p}.status`),
      `${p}.status`,
      "変更の種別",
    );
    const ids = evidenceRefs(entry.evidence, `${p}.evidence`);
    const has = (side: Side) => ids.some((id) => sideById.get(id) === side);
    for (const side of needs[status] ?? [])
      if (!has(side))
        err(`${p}.evidence`, `${STATUS_LABEL[status]}には${SIDE_LABEL[side]}の根拠が必要です`);
    if (status === "added" && has("baseline"))
      err(`${p}.evidence`, "追加に比較元の根拠は使えません");
    if (status === "removed" && has("target"))
      err(`${p}.evidence`, "削除に対象版の根拠は使えません");
    return {
      feature: str(entry.feature, `${p}.feature`),
      status,
      who: str(entry.who, `${p}.who`),
      summary: str(entry.summary, `${p}.summary`),
      action: str(entry.action, `${p}.action`),
      evidence: ids,
    };
  });
  if (changes.length && !baseline)
    err("model.changes", "変更点には model.baseline（比較元）が必要です");
  if (baseline && !changes.length)
    err("model.changes", "比較元を指定したときは変更点が 1 件以上必要です");

  // 判断図: 単一の始点（start）、木（循環・合流の禁止）、到達不能・未定義の参照・終端のない経路の禁止、規模の上限。
  const decisionOf = (v: Json, p: string): Decision | undefined => {
    if (v === undefined) return undefined;
    const d = obj(v, p, ["start", "nodes"], ["start", "nodes"]) ?? {};
    const start = str(d.start, `${p}.start`);
    const nodes = arr(d.nodes, `${p}.nodes`).map((x, i): DecisionNode => {
      const q = `${p}.nodes[${i}]`;
      const n = obj(x, q, ["id", "question", "options", "result"], ["id"]) ?? {};
      const isQuestion = n.question !== undefined;
      if (isQuestion === (n.result !== undefined))
        err(q, "question か result のどちらか一方だけが必要です");
      let options: DecisionNode["options"] = [];
      if (isQuestion) {
        options = arr(n.options, `${q}.options`).map((o, j) => {
          const oo = obj(o, `${q}.options[${j}]`, ["label", "next"], ["label", "next"]) ?? {};
          return {
            label: str(oo.label, `${q}.options[${j}].label`),
            next: str(oo.next, `${q}.options[${j}].next`),
          };
        });
        if (Array.isArray(n.options) && options.length === 0)
          err(`${q}.options`, "選択肢がありません。結果で終わらない経路になります");
        if (options.length > DECISION.maxOptions)
          err(`${q}.options`, `選択肢が ${DECISION.maxOptions} 件を超えています`);
      } else if (n.options !== undefined)
        err(`${q}.options`, "結果のノードに選択肢は付けられません");
      return {
        id: str(n.id, `${q}.id`),
        ...(isQuestion ? { question: claim(n.question, `${q}.question`) } : {}),
        ...(n.result !== undefined ? { result: claim(n.result, `${q}.result`) } : {}),
        options,
      };
    });
    if (nodes.length > DECISION.maxNodes) {
      err(`${p}.nodes`, `ノードが ${DECISION.maxNodes} 個を超えています`);
      return undefined;
    }
    const byId = new Map<string, DecisionNode>();
    nodes.forEach((n, i) => {
      if (byId.has(n.id)) err(`${p}.nodes[${i}].id`, `ノード ID "${n.id}" が重複しています`);
      byId.set(n.id, n);
    });
    if (!byId.has(start)) {
      if (start) err(`${p}.start`, `始点 "${start}" のノードがありません`);
      return undefined;
    }
    const incoming = new Map<string, number>();
    nodes.forEach((n, i) =>
      n.options.forEach((o, j) => {
        if (!byId.has(o.next))
          return err(
            `${p}.nodes[${i}].options[${j}].next`,
            `存在しないノード "${o.next}" を参照しています`,
          );
        incoming.set(o.next, (incoming.get(o.next) ?? 0) + 1);
        if (incoming.get(o.next) === 2)
          err(
            `${p}.nodes`,
            `ノード "${o.next}" が複数の選択肢から参照されています（判断図は木です）`,
          );
      }),
    );
    const state = new Map<string, "open" | "done">();
    const cycle = (id: string) => {
      if (state.get(id) === "done") return;
      if (state.get(id) === "open") return err(`${p}.nodes`, `ノード "${id}" を含む循環があります`);
      state.set(id, "open");
      for (const o of byId.get(id)?.options ?? []) if (byId.has(o.next)) cycle(o.next);
      state.set(id, "done");
    };
    nodes.forEach((n) => cycle(n.id));
    const depth = new Map<string, number>([[start, 1]]);
    const queue = [start];
    for (const id of queue)
      for (const o of byId.get(id)?.options ?? [])
        if (byId.has(o.next) && !depth.has(o.next)) {
          depth.set(o.next, (depth.get(id) ?? 0) + 1);
          queue.push(o.next);
        }
    nodes.forEach((n, i) => {
      if (!depth.has(n.id)) err(`${p}.nodes[${i}]`, `始点から到達できません（ノード "${n.id}"）`);
    });
    const deepest = Math.max(
      ...[...depth].filter(([id]) => byId.get(id)?.question).map(([, k]) => k),
      0,
    );
    if (deepest > DECISION.maxDepth)
      err(`${p}.nodes`, `質問の深さが ${DECISION.maxDepth} 段を超えています`);
    return { start, nodes };
  };

  const features = arr(root.features, "model.features").map((v, i): Feature => {
    const p = `model.features[${i}]`;
    const featureIn =
      obj(
        v,
        p,
        [
          "name",
          "availability",
          "purpose",
          "operations",
          "flow",
          "conditions",
          "exceptions",
          "constraints",
          "actions",
          "states",
          "decision",
          "flowCaption",
          "statesCaption",
          "decisionCaption",
          "proposal",
          "id",
          "category",
          "audience",
        ],
        ["name", "purpose", "flow"],
      ) ?? {};
    const availability = pick(
      AVAIL_LABEL,
      featureIn.availability === undefined
        ? "unknown"
        : str(featureIn.availability, `${p}.availability`),
      `${p}.availability`,
      "提供状況",
    );
    const proposalIn =
      featureIn.proposal === undefined ? undefined : str(featureIn.proposal, `${p}.proposal`);
    if (proposalIn && !(PROPOSALS as readonly string[]).includes(proposalIn))
      err(`${p}.proposal`, `提案区分は ${PROPOSALS.join(" / ")} のいずれかです`);
    // wiki は提供状況が proposed の機能だけを別枠に出すので、提案区分もそれと一致させる。
    else if (proposalIn && (availability === "proposed") !== (proposalIn === "proposed"))
      err(
        `${p}.proposal`,
        availability === "proposed"
          ? "提供状況が proposed の機能の提案区分は proposed です"
          : "提案区分が proposed になるのは、提供状況が proposed の機能だけです",
      );
    const flow = claims(featureIn.flow, `${p}.flow`, false, true);
    if (Array.isArray(featureIn.flow) && featureIn.flow.length === 0)
      err(`${p}.flow`, "手順が 1 件以上必要です");
    const states =
      featureIn.states === undefined ? undefined : statesModel(featureIn.states, `${p}.states`);
    return {
      name: str(featureIn.name, `${p}.name`),
      ...(states ? { states } : {}),
      availability,
      purpose: str(featureIn.purpose, `${p}.purpose`),
      operations: strs(featureIn.operations, `${p}.operations`, true),
      flow,
      conditions: claims(featureIn.conditions, `${p}.conditions`),
      exceptions: claims(featureIn.exceptions, `${p}.exceptions`),
      constraints: claims(featureIn.constraints, `${p}.constraints`),
      actions: claims(featureIn.actions, `${p}.actions`),
      ...(featureIn.decision !== undefined
        ? { decision: decisionOf(featureIn.decision, `${p}.decision`) }
        : {}),
      ...(["flowCaption", "statesCaption", "decisionCaption"] as const).reduce(
        (o, k) => (featureIn[k] === undefined ? o : { ...o, [k]: str(featureIn[k], `${p}.${k}`) }),
        {},
      ),
      ...(proposalIn && (PROPOSALS as readonly string[]).includes(proposalIn)
        ? { proposal: proposalIn as Proposal }
        : {}),
      ...(["id", "category", "audience"] as const).reduce(
        (o, k) => (featureIn[k] === undefined ? o : { ...o, [k]: str(featureIn[k], `${p}.${k}`) }),
        {},
      ),
    };
  });

  conflicts.forEach((c, i) => {
    if (
      c.feature &&
      !features.some((f) => f.name === c.feature) &&
      !changes.some((x) => x.feature === c.feature)
    )
      err(
        `model.conflicts[${i}].feature`,
        `機能「${c.feature}」は model.features にも model.changes にもありません`,
      );
  });

  const proposedNames = new Set(
    features.filter((f) => f.availability === "proposed").map((f) => f.name),
  );
  changes.forEach((change, i) => {
    if (change.status !== "removed" && proposedNames.has(change.feature))
      err(
        `model.changes[${i}].feature`,
        `機能「${change.feature}」は proposed のため、${STATUS_LABEL[change.status]}として載せられません（removed のみ可）`,
      );
  });

  // 機能名の重複と、ストーリー図（stories）。機能名は参照の鍵なので一意にする。
  const seenNames = new Set<string>();
  features.forEach((f, i) => {
    if (f.name && seenNames.has(f.name))
      err(`model.features[${i}].name`, `機能名「${f.name}」が重複しています`);
    seenNames.add(f.name);
  });
  const stories = arr(root.stories, "model.stories", true).map((v, i): Story => {
    const p = `model.stories[${i}]`;
    const keys = ["who", "purpose", "features", "evidence"];
    const entry = obj(v, p, keys, keys) ?? {};
    const names = strs(entry.features, `${p}.features`);
    if (Array.isArray(entry.features) && names.length === 0)
      err(`${p}.features`, "機能を 1 件以上参照する必要があります");
    if (names.length > MAX_STORY_FEATURES)
      err(`${p}.features`, `1 つのストーリーが参照できる機能は ${MAX_STORY_FEATURES} 件までです`);
    names.forEach((n, j) => {
      const f = features.find((x) => x.name === n);
      if (n && !f) err(`${p}.features[${j}]`, `機能「${n}」は model.features にありません`);
      else if (f?.availability === "proposed")
        err(`${p}.features[${j}]`, `機能「${n}」は proposed のため、ストーリーに載せられません`);
    });
    const ids = evidenceRefs(entry.evidence, `${p}.evidence`);
    targetOnly(ids, `${p}.evidence`);
    return {
      who: str(entry.who, `${p}.who`),
      purpose: str(entry.purpose, `${p}.purpose`),
      features: names,
      evidence: ids,
    };
  });
  if (stories.length > MAX_STORIES)
    err("model.stories", `ストーリーは ${MAX_STORIES} 件までです（${stories.length} 件）`);
  // 描画と同じく、利用者と機能は別の枠なので、同名でも別々に数えて合計する。
  const storyNodes =
    new Set(stories.map((s) => s.who)).size + new Set(stories.flatMap((s) => s.features)).size;
  const storyEdges = stories.reduce((n, s) => n + s.features.length, 0);
  if (storyNodes > MAX_DIAGRAM_NODES)
    err("model.stories", `図のノードが ${MAX_DIAGRAM_NODES} 個を超えます（${storyNodes} 個）`);
  if (storyEdges > MAX_DIAGRAM_EDGES)
    err("model.stories", `図の辺が ${MAX_DIAGRAM_EDGES} 本を超えます（${storyEdges} 本）`);

  // 機能 ID は、省略時の連番も含めて、現行の機能の間で重複させない（document の機能一覧の列）。
  const currentFeatures = features.filter((f) => f.availability !== "proposed");
  const ids = currentFeatures.map(featureId);
  ids.forEach((id, i) => {
    if (ids.indexOf(id) !== i)
      err(
        `model.features[${features.indexOf(currentFeatures[i]!)}].id`,
        `機能 ID「${id}」が重複しています（省略した機能には F-001 からの連番が付きます）`,
      );
  });
  const exampleIds = new Set<string>();
  const examples = arr(root.examples, "model.examples", true).map((v, i): Example => {
    const p = `model.examples[${i}]`;
    const keys = ["id", "feature", "title", "expected", "evidence"];
    const entry = obj(v, p, keys, keys) ?? {};
    const id = str(entry.id, `${p}.id`);
    if (id && exampleIds.has(id)) err(`${p}.id`, `代表例の ID「${id}」が重複しています`);
    exampleIds.add(id);
    const feature = str(entry.feature, `${p}.feature`);
    if (feature && !features.some((f) => f.name === feature))
      err(`${p}.feature`, `機能「${feature}」は model.features にありません`);
    const ids = evidenceRefs(entry.evidence, `${p}.evidence`);
    targetOnly(ids, `${p}.evidence`);
    return {
      id,
      feature,
      title: str(entry.title, `${p}.title`),
      expected: str(entry.expected, `${p}.expected`),
      evidence: ids,
    };
  });

  // 文書規則。版の指定があれば違反はエラー、なければ警告。
  let writingRules: string | undefined;
  if (root.writingRules !== undefined) {
    writingRules = str(root.writingRules, "model.writingRules");
    if (writingRules && !WRITING.versions.includes(writingRules))
      err(
        "model.writingRules",
        `規則の版は ${WRITING.versions.map((x) => `"${x}"`).join(" / ")} のみ対応です`,
      );
  }
  const fixed = [...glossary.map((g) => g.term), ...features.flatMap((f) => f.operations)];
  const prose: [string, string][] = [
    ["model.title", title],
    ["model.summary", summary],
    ...overview.map((t, i): [string, string] => [`model.overview[${i}]`, t]),
    ...(storiesCaption ? [["model.storiesCaption", storiesCaption] as [string, string]] : []),
    ...(["investigated", "notInvestigated"] as const).flatMap((k) =>
      scope[k].map((t, i): [string, string] => [`model.scope.${k}[${i}]`, t]),
    ),
    ...unconfirmed.map((t, i): [string, string] => [`model.unconfirmed[${i}]`, t]),
    ...glossary.map((g, i): [string, string] => [`model.glossary[${i}].meaning`, g.meaning]),
    ...conflicts.flatMap((c, i): [string, string][] => [
      [`model.conflicts[${i}].summary`, c.summary],
      [`model.conflicts[${i}].code`, c.code.text],
      [`model.conflicts[${i}].decision`, c.decision.text],
    ]),
    ...changes.flatMap((c, i): [string, string][] => [
      [`model.changes[${i}].who`, c.who],
      [`model.changes[${i}].summary`, c.summary],
      [`model.changes[${i}].action`, c.action],
    ]),
    ...examples.flatMap((x, i): [string, string][] => [
      [`model.examples[${i}].title`, x.title],
      [`model.examples[${i}].expected`, x.expected],
    ]),
    ...stories.flatMap((s, i): [string, string][] => [
      [`model.stories[${i}].who`, s.who],
      [`model.stories[${i}].purpose`, s.purpose],
    ]),
    ...features.flatMap((f, i): [string, string][] => [
      [`model.features[${i}].purpose`, f.purpose],
      ...(["category", "audience"] as const).flatMap((k): [string, string][] =>
        f[k] ? [[`model.features[${i}].${k}`, f[k]!]] : [],
      ),
      ...(["flowCaption", "statesCaption", "decisionCaption"] as const).flatMap(
        (k): [string, string][] => (f[k] ? [[`model.features[${i}].${k}`, f[k]!]] : []),
      ),
      ...(["flow", "conditions", "exceptions", "constraints", "actions"] as const).flatMap((k) =>
        f[k].map((c, j): [string, string] => [`model.features[${i}].${k}[${j}]`, c.text]),
      ),
      ...(f.decision?.nodes ?? []).flatMap((n, j): [string, string][] => [
        [`model.features[${i}].decision.nodes[${j}]`, (n.question ?? n.result)?.text ?? ""],
        ...n.options.map((o, k): [string, string] => [
          `model.features[${i}].decision.nodes[${j}].options[${k}]`,
          o.label,
        ]),
      ]),
    ]),
  ];
  const warnings: string[] = [];
  conflicts.forEach((c, i) => {
    if (c.feature || c.scope) return;
    const msg = `model.conflicts[${i}].feature: 食い違いが関わる機能名を書いてください（機能名は changes にだけある場合も可。ガイドの対象外で見つけたものは scope: "out-of-scope" を書く）。書かないと、どの機能が関わるか特定できないため、ガイド全体の必要な対応を保留にします`;
    if (writingRules) errors.push(msg);
    else warnings.push(`警告 ${msg}`);
  });
  // 見た目の規則（版 2）。版が 1 以下のモデルは、従来どおり何も言わない。
  const visual = (msg: string) => {
    if (writingRules === "2") errors.push(msg);
  };
  if (!overview.length)
    visual("model.overview: 冒頭の「このガイドでわかること」を 1〜3 行で書いてください");
  const oneSentence = (path: string, text: string | undefined, why: string) => {
    if (text === undefined) return visual(`${path}: ${why}を 1 文で書いてください`);
    if (
      unquoted(text)
        .split(/[。！？!?\n]/)
        .filter((x) => x.trim()).length !== 1 ||
      !/[。！？!?]$/.test(text.trim())
    )
      visual(`${path}: 1 文で、句点で終えて書いてください`);
  };
  features.forEach((f, i) => {
    const p = `model.features[${i}]`;
    oneSentence(`${p}.flowCaption`, f.flowCaption, "流れ図が主張すること");
    if (f.states) oneSentence(`${p}.statesCaption`, f.statesCaption, "状態遷移図が主張すること");
    if (f.decision) oneSentence(`${p}.decisionCaption`, f.decisionCaption, "判断図が主張すること");
    if (!f.states && f.statesCaption) visual(`${p}.statesCaption: 状態遷移図がありません`);
    if (!f.decision && f.decisionCaption) visual(`${p}.decisionCaption: 判断図がありません`);
  });
  if (stories.length)
    oneSentence("model.storiesCaption", storiesCaption, "ストーリー図が主張すること");
  for (const [path, text] of prose) {
    // 絵文字と ASCII アートは見た目の規則なので、エラーにするのは版 2 だけ。
    if (PICTURE.test(text))
      (writingRules === "2" ? errors : warnings).push(
        `${writingRules === "2" ? "" : "警告 "}${path}: 絵文字か ASCII アート（罫線・記号の連続）があります`,
      );
    for (const msg of checkProse(text, fixed))
      (writingRules ? errors : warnings).push(`${writingRules ? "" : "警告 "}${path}: ${msg}`);
  }

  if (!errors.length)
    errors.push(...validateCore(toCore({ features, glossary, evidence, examples })));
  if (errors.length) return { errors, warnings };
  return {
    errors,
    warnings,
    model: {
      title,
      summary,
      target,
      baseline,
      changes,
      scope,
      evidence,
      glossary,
      unconfirmed,
      conflicts,
      features,
      writingRules,
      ...(root.stories !== undefined ? { stories } : {}),
      ...(storiesCaption ? { storiesCaption } : {}),
      overview,
      examples,
    },
  };
}

// ---- 投影 ----
const HELD_ACTION =
  "必要な対応は確定していません。巻末の「コードと業務判断の食い違い」を確認してください。";
// 確認できていない手順が外れた位置に差し込む印。巻末の「確認できていない事項」へ誘導する。
const GAP_POINTER = "巻末の「確認できていない事項」を確認してください。";
const GAP = { text: `ここに確認できていない手順があります。${GAP_POINTER}`, gap: true as const };
// 出力に渡す項目だけを新しいデータへ写す。public は根拠・コミット ID を含めない。
function project(m: Model, audience: Audience, format: Format) {
  const internal = audience === "internal";
  const byId = new Map(m.evidence.map((e) => [e.id, e]));
  const find = (id: string): Evidence => {
    const found = byId.get(id);
    if (!found) throw new Error(`根拠 ${id} がありません（validate を通ったモデルでは起きません）`);
    return found;
  };
  // 根拠本体は internal だけに渡す。public は根拠区分も根拠も持たない。
  const cite = (ids: string[]) => (internal ? { evidence: ids.map(find) } : {});
  // 本文と図に載せるのは、コードで確認した事実と承認済み判断だけ。確認した根拠が 1 件でもあれば残す
  // （区分が混在する主張も残る）。外れた主張は、巻末の平文（unconfirmed）へ回す。
  const dropped: string[] = [];
  const confirmed = (ids: string[]) =>
    ids.some((id) => ["code-verified", "approved-decision"].includes(find(id).kind));
  const keep = <T extends { evidence: string[] }>(
    xs: T[],
    label: (x: T) => string,
    ok: (x: T) => boolean = (x) => confirmed(x.evidence),
  ) => xs.filter((x) => ok(x) || (dropped.push(label(x)), false));
  const claim = (x: Claim) => ({
    text: x.text,
    ...(x.group ? { group: x.group } : {}),
    ...cite(x.evidence),
  });
  // 食い違いが feature で指された機能は、必要な対応を確定させない。feature のない食い違いが 1 件でもあれば、
  // 関わる手順を特定できないので、ガイド全体で確定させない。
  const named = new Set(m.conflicts.flatMap((c) => (c.feature ? [c.feature] : [])));
  const holdAll = m.conflicts.some((c) => !c.feature && !c.scope);
  const held = { has: (name: string) => holdAll || named.has(name) };
  // 確認した遷移だけを残す。図に出す状態は、残った遷移の端点と初期状態。残る遷移がなければ図を出さない。
  const statesView = (name: string, s: States) => {
    const kept = keep(
      s.transitions,
      (t) => `${name}: 状態遷移 ${t.from}から${t.to}へ（${t.operation}）`,
    );
    if (!kept.length) return undefined;
    const used = new Set([s.initial, ...kept.flatMap((t) => [t.from, t.to])]);
    return {
      initial: s.initial,
      names: s.names.filter((n) => used.has(n)),
      transitions: kept.map((t) => ({
        from: t.from,
        to: t.to,
        operation: t.operation,
        ...cite(t.evidence),
      })),
    };
  };
  // 判断図は、質問と選択肢の木を始点からの順（先行順）に並べ、連番で参照する（作成者の ID は出力に渡さない）。
  // 確認できていない主張が 1 件でもあれば図ごと外し、その主張を巻末へ回す。食い違いのある機能の結果は確定させない。
  type ViewNode = {
    question?: string;
    result?: string;
    options: { label: string; next: number }[];
    evidence?: Evidence[];
  };
  const decision = (f: Feature, isHeld: boolean): ViewNode[] | undefined => {
    if (!f.decision) return undefined;
    const byNode = new Map(f.decision.nodes.map((n) => [n.id, n]));
    const order: DecisionNode[] = [];
    const walk = (id: string) => {
      const n = byNode.get(id)!;
      order.push(n);
      n.options.forEach((o) => walk(o.next));
    };
    walk(f.decision.start);
    const claimOf = (n: DecisionNode) => (n.question ?? n.result)!;
    const loose = order.filter((n) => !confirmed(claimOf(n).evidence));
    if (loose.length) {
      loose.forEach((n) => dropped.push(`${f.name}: ${claimOf(n).text}`));
      return undefined;
    }
    const index = new Map(order.map((n, i) => [n.id, i]));
    return order.map((n) =>
      n.question
        ? {
            question: n.question.text,
            options: n.options.map((o) => ({
              label: o.label,
              next: index.get(o.next)!,
            })),
            ...cite(n.question.evidence),
          }
        : {
            result: isHeld ? HELD_ACTION : n.result!.text,
            options: [],
            ...(isHeld ? {} : cite(n.result!.evidence)),
          },
    );
  };
  // 受入条件は、引く根拠がすべて確認した区分（コードで確認・承認済み判断）の代表例だけ。推測や未確認が 1 件でも混ざる
  // 代表例は受入条件に出さず、巻末へ回す（document だけ。wiki は代表例を使わない）。
  const featureOf = (name: string) => m.features.find((f) => f.name === name)!;
  const acceptance = (name: string) => {
    const mine = core.examples.filter((x) => x.feature === name);
    const ok = mine.filter((x) => x.evidence.every((id) => isConfirmed(find(id).kind)));
    // 提案の機能の代表例は、受入条件にも巻末にも出さない。
    if (format === "document" && featureOf(name).availability !== "proposed")
      for (const x of mine.filter((x) => !ok.includes(x)))
        dropped.push(`代表例「${x.title}」（${name}）: ${x.expected}`);
    return ok.map(({ title, expected }) => ({ title, expected }));
  };
  const feature = (f: Feature) => {
    const claims = (xs: Claim[], label = (x: Claim) => `${f.name}: ${x.text}`) =>
      keep(xs, label).map(claim);
    const heldLabel = () => `${f.name}: 必要な対応（保留中・未確認）`;
    // 手順は、外れた位置に印を差し込む（前後の確認済みの手順を連続した流れに見せない）。全手順が外れたときは印も出さない。
    const flow = (xs: Claim[]) => {
      const out: (ReturnType<typeof claim> | typeof GAP)[] = [];
      let gap = false;
      for (const x of xs) {
        if (!confirmed(x.evidence)) {
          dropped.push(`${f.name}: ${x.text}`);
          gap = true;
          continue;
        }
        if (gap) out.push(GAP);
        gap = false;
        out.push(claim(x));
      }
      if (gap && out.length) out.push(GAP);
      return out;
    };
    return {
      name: f.name,
      availability: f.availability,
      purpose: f.purpose,
      operations: f.operations,
      flow: flow(f.flow),
      conditions: claims(f.conditions),
      exceptions: claims(f.exceptions),
      constraints: claims(f.constraints),
      // 保留中でも未確認の対応は巻末へ集める（本文には出さない）。
      actions: held.has(f.name) ? (claims(f.actions, heldLabel), []) : claims(f.actions),
      held: held.has(f.name),
      states: f.states && statesView(f.name, f.states),
      decision: decision(f, held.has(f.name)),
      flowCaption: f.flowCaption,
      statesCaption: f.statesCaption,
      decisionCaption: f.decisionCaption,
      // document だけが使う項目。wiki の投影には入れない（走査が見えない項目で失敗しないように）。
      id: format === "document" ? f.id : undefined,
      category: format === "document" ? f.category : undefined,
      audience: format === "document" ? f.audience : undefined,
      // 受入条件は、承認済み判断かコードで確認した根拠に基づく代表例だけ。確認できていないものは巻末へ回す（document だけ）。
      examples: format === "document" ? acceptance(f.name) : [],
    };
  };
  const actionOf = (x: Change) => (held.has(x.feature) ? HELD_ACTION : x.action);
  // changed は、対象版と比較元の両方に確認した根拠があるときだけ本文に残す。
  const confirmedOn = (x: Change, side: Side) =>
    confirmed(x.evidence.filter((id) => find(id).version === side));
  const changes = keep(
    m.changes,
    (x) => `${x.feature}: ${x.who} ${x.summary}（必要な対応: ${actionOf(x)}）`,
    (x) =>
      x.status === "changed"
        ? confirmedOn(x, "target") && confirmedOn(x, "baseline")
        : confirmed(x.evidence),
  ).map((x) => ({
    feature: x.feature,
    status: x.status,
    who: x.who,
    summary: x.summary,
    action: actionOf(x),
    ...cite(x.evidence),
  }));
  const core = toCore(m);
  const current = core.features.filter((f) => f.proposal === "current").map(feature);
  const proposed = core.features.filter((f) => f.proposal === "proposed").map(feature);
  // ストーリー図は、確認した根拠のある話だけ（提案中の機能は validate が参照を拒否済み）。unconfirmed より先に評価する。
  const stories = keep(
    m.stories ?? [],
    (s) => `ストーリー: ${s.who} ${s.purpose}（${s.features.join("、")}）`,
  ).map((s) => ({
    who: s.who,
    purpose: s.purpose,
    features: s.features,
    ...cite(s.evidence),
  }));
  const release = (r: Release) => ({
    name: r.versionName ?? "",
    confirmedOn: r.confirmedOn,
    ...(internal ? { commit: r.commit } : {}),
  });
  return {
    audience,
    title: m.title,
    summary: m.summary,
    overview: m.overview,
    storiesCaption: m.storiesCaption,
    version: release(m.target),
    ...(m.baseline ? { baseline: release(m.baseline) } : {}),
    changes,
    scope: m.scope,
    glossary: core.terms.map(({ term, meaning }) => ({ term, meaning })),
    unconfirmed: [...m.unconfirmed, ...dropped],
    conflicts: m.conflicts.map((x) => ({
      summary: x.summary,
      code: claim(x.code),
      decision: claim(x.decision),
    })),
    current,
    proposed,
    stories,
  };
}
type View = ReturnType<typeof project>;

// 最後の安全網。完全な保証ではなく、登録済みの値と典型的な形だけを検出する。
function leaks(m: Model, view: View, html: string): string[] {
  // 登録済みの値。symbol は短い識別子（`D` など）が通常の文章（`PDF`）に紛れて一致しないよう、識別子の境界で照合する。
  // path と commit は部分一致のまま。拒否メッセージには、一致した根拠の ID と項目だけを出し、値は出さない。
  const IDENT = "A-Za-z0-9_$";
  const quote = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const secrets: { where: string; test: (text: string) => boolean }[] = [];
  const addExact = (where: string, value?: string) => {
    if (value) secrets.push({ where, test: (text) => text.includes(value) });
  };
  const addIdentifier = (where: string, value?: string) => {
    if (!value) return;
    const re = new RegExp(`(?<![${IDENT}])${quote(value)}(?![${IDENT}])`);
    secrets.push({ where, test: (text) => re.test(text) });
  };
  addExact("target.commit", m.target.commit);
  if (m.baseline) addExact("baseline.commit", m.baseline.commit);
  for (const e of m.evidence) {
    addExact(`根拠 ${e.id} の path`, e.path);
    addIdentifier(`根拠 ${e.id} の symbol`, e.symbol);
    addExact(`根拠 ${e.id} の commit`, e.commit);
  }
  const patterns = [
    /\b[0-9a-f]{40}\b/,
    /\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,39}\b/,
    /\bADR[- ]?\d+/i,
    /\bissues?[ #-]*\d+/i,
    /(^|[^\w&])#\d+\b/,
    /\b(?:refs\/heads|origin)\/[\w./-]+/,
    /\.(?:ts|js|mjs|py|md|json|tsx|rs|go)\b/,
  ];
  // 列挙値と日付は、利用者の自由記述ではなくスキルが定めた固定の値。登録済みの短い値（例: シンボル `i`）に
  // 偶然一致して、正当な public の生成を妨げないよう、走査から除く。除くのは検証済みの項目の正確な位置だけで、
  // 同じ名前の別の項目や、新しく足した項目は走査される。
  const fixed =
    /^出力\.(?:audience|(?:version|baseline)\.confirmedOn|changes\[\d+\]\.status|(?:current|proposed)\[\d+\]\.availability)$/;
  const found: string[] = [];
  const walk = (v: unknown, path: string) => {
    if (typeof v === "string") {
      if (fixed.test(path)) return;
      for (const s of secrets)
        if (s.test(v)) found.push(`${path}: 登録済みの内部情報を含みます（${s.where}）`);
      for (const re of patterns)
        if (re.test(v)) found.push(`${path}: 内部情報の形式 ${re} に一致します`);
    } else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`));
    else if (v && typeof v === "object")
      for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`);
  };
  walk(view, "出力");
  // 最終の HTML も走査する。SVG の属性・title・aria-label・図の見出しなど、投影後に加わる文字を含む。
  // 固定の CSS と、図の内部 ID や class などの構造用の属性は除く。読者に見える・読み上げられる文字（本文・title・
  // 説明用の属性）だけを、エスケープを元に戻して照合する。
  const rendered = html
    .replace(/<style>[\s\S]*?<\/style>/g, "")
    .replace(/<[^>]*>/g, (tag) =>
      [...tag.matchAll(/\s(?:aria-label|aria-description|alt|title)="([^"]*)"/g)]
        .map((a) => ` ${a[1]} `)
        .join(""),
    )
    .replace(
      /&(quot|#39|lt|gt|amp);/g,
      (_, e: string) => ({ quot: '"', "#39": "'", lt: "<", gt: ">", amp: "&" })[e] ?? "",
    );
  walk(rendered, "HTML");
  return found;
}

// ---- HTML ----
const esc = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
const CSS = `:root{color-scheme:light dark;--bg:#fff;--fg:#1a1a1a;--muted:#555;--line:#c8c8c8;--accent:#0b5cad}
@media(prefers-color-scheme:dark){:root{--bg:#161616;--fg:#eee;--muted:#aaa;--line:#444;--accent:#7ab7ff}}
body{margin:0;background:var(--bg);color:var(--fg);font:1rem/1.85 "Hiragino Sans","Noto Sans JP","Yu Gothic",Meiryo,system-ui,sans-serif;overflow-wrap:anywhere}h1,h2,h3{text-wrap:balance}
@media(min-width:45em){main p,main li,figcaption{word-break:auto-phrase}}
main{max-width:42rem;margin:0 auto;padding:1rem 1.25rem 4rem}
h1{font-size:1.75rem;line-height:1.4}h2{font-size:1.4rem;border-bottom:2px solid var(--line);padding-bottom:.25rem;margin-top:2.5rem}h3{font-size:1.15rem;margin-top:1.75rem}
h4{margin-block:1.5rem .25rem}h4+ul,h4+ol{margin-block-start:.25rem}
a{color:var(--accent);text-underline-offset:.18em}a:focus-visible,summary:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
section:target>:is(h2,h3) a{text-decoration-thickness:.14em}
.badge{display:inline-block;border:1px solid var(--fg);border-radius:.25rem;padding:0 .4rem;margin-left:.4rem;font-size:.875rem;line-height:1.6}
.muted{color:var(--muted)}.box{border:1px solid var(--line);border-left:6px solid var(--fg);padding:.5rem 1rem;margin:1rem 0}
details{margin:.25rem 0 .75rem}summary{cursor:pointer}ol,ul{padding-left:1.5rem}code{font-family:ui-monospace,monospace}
section[id],h2,h3{scroll-margin-top:1rem}
.skip{position:absolute;left:-999px}.skip:focus{left:1rem;top:1rem;background:var(--bg);padding:.25rem .5rem;z-index:2}
.box>strong:first-child{display:block}.def{color:var(--muted)}
main:focus{outline:none}
nav li{margin-block:.375rem;line-height:1.55}
@media screen and (min-width:88rem){nav{position:fixed;top:2rem;left:max(1.25rem,calc(50% - 38rem));width:14rem;max-height:calc(100vh - 4rem);overflow:auto;font-size:.9375rem}nav h2{margin-top:0;font-size:1.1rem}}
figure.flow{margin:1rem 0}.diagram{overflow:auto;border:1px solid var(--line);padding:.5rem}.diagram:focus-visible{outline:3px solid var(--accent)}svg{display:block;max-width:none;color:var(--fg)}svg text{fill:var(--fg)}svg .node rect{fill:var(--bg);stroke:var(--fg);stroke-width:2}svg .node rect.initial{fill:none;stroke-width:1.5}svg .edge{fill:none;stroke:var(--fg);stroke-width:2}svg .head{fill:var(--fg)}svg .group rect{fill:none;stroke:var(--muted);stroke-width:2}figcaption{color:var(--muted)}
@media print{details:not([open])::details-content{content-visibility:visible;display:block}body{background:#fff;color:#000;font-size:11pt;line-height:1.7}nav{position:static}a{color:inherit;text-decoration:none}main{max-width:none;padding:0}.skip{display:none}li,.box{break-inside:avoid}h2,h3,h4{break-after:avoid}.diagram{overflow:visible}svg{max-width:100%;height:auto}}`;

// ---- 流れ図（Dagre） ----
const MAX_STEPS = 30; // これを超える流れは単純フローとして読めないので、配置せず失敗させる。
const PX = 14; // 本文の文字サイズ（px）
const textWidth = (s: string) =>
  [...s].reduce((w, ch) => w + (ch.charCodeAt(0) < 256 ? PX * 0.6 : PX), 0);
function wrap(s: string, max: number): string[] {
  const lines: string[] = [];
  let cur = "";
  for (const ch of s) {
    if (cur && textWidth(cur + ch) > max) {
      // 英数字の語の途中では割らず、語ごと次の行へ送る。
      const word = /[A-Za-z0-9]/.test(ch) ? (/[A-Za-z0-9]+$/.exec(cur)?.[0] ?? "") : "";
      lines.push(word.length < cur.length ? cur.slice(0, cur.length - word.length) : cur);
      cur = word.length < cur.length ? word : "";
    }
    cur += ch;
  }
  return [...lines, cur];
}

type Step = { text: string; group?: string[] };
const layoutFail = (name: string, why: string): never => {
  throw new Error(`図の配置に失敗しました（機能「${name}」: ${why}）`);
};
const num = (name: string, n: number | undefined) =>
  n === undefined || !Number.isFinite(n)
    ? layoutFail(name, "配置結果の座標が不正です")
    : Math.round(n * 10) / 10;

// 手順の枠の寸法と文言。Dagre と ELK.js の図で共有する。
const sized = (body: string[]) => ({
  body,
  width: Math.max(...body.map(textWidth)) + 24,
  height: body.length * 20 + 16,
});
const boxOf = (text: string, max: number) => sized(wrap(text, max));
const stepBox = (s: Step, i: number) => boxOf(`${i + 1}. ${s.text}`, 280);
type Box = ReturnType<typeof sized> & { initial?: boolean };

// ELK.js の layered 配置の共通設定。図の種類ごとに違うのは、向きと間隔だけ。
const elkLayout = (
  direction: "DOWN" | "RIGHT",
  nodeGap: number,
  layerGap: number,
  nested = false,
) => ({
  "elk.algorithm": "layered",
  "elk.direction": direction,
  ...(nested ? { "elk.hierarchyHandling": "INCLUDE_CHILDREN" } : {}),
  "elk.json.shapeCoords": "ROOT",
  "elk.json.edgeCoords": "ROOT",
  "elk.padding": "[top=16,left=16,bottom=16,right=16]",
  "elk.spacing.nodeNode": String(nodeGap),
  "elk.layered.spacing.nodeNodeBetweenLayers": String(layerGap),
});

function nodeSvg(
  name: string,
  box: Box,
  pos: { x: number; y: number; width: number; height: number },
) {
  const [x, y, w, h] = [pos.x, pos.y, pos.width, pos.height].map((v) => num(name, v));
  drawn.nodes.push({ x, y, width: w, height: h });
  const texts = box.body
    .map(
      (l, j) => `<text x="${num(name, x + 12)}" y="${num(name, y + 24 + j * 20)}">${esc(l)}</text>`,
    )
    .join("");
  // 初期状態は、内側にもう 1 つ枠を重ねて二重線にする（色に頼らず形で区別する）。
  const inner = box.initial
    ? `<rect class="initial" x="${num(name, x + 4)}" y="${num(name, y + 4)}" width="${num(name, w - 8)}" height="${num(name, h - 8)}" rx="3"/>`
    : "";
  return `<g class="node"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6"/>${inner}${texts}</g>`;
}

function edgeSvg(name: string, p: { x: number; y: number }[]) {
  drawn.edges.push(p);
  const [prev, tip] = [p[p.length - 2], p[p.length - 1]];
  const angle = Math.atan2(tip.y - prev.y, tip.x - prev.x);
  const wing = (d: number) =>
    `${num(name, tip.x - 9 * Math.cos(angle - d))},${num(name, tip.y - 9 * Math.sin(angle - d))}`;
  return (
    `<polyline class="edge" points="${p.map((pt) => `${num(name, pt.x)},${num(name, pt.y)}`).join(" ")}"/>` +
    `<polygon class="head" points="${num(name, tip.x)},${num(name, tip.y)} ${wing(0.4)} ${wing(-0.4)}"/>`
  );
}

// 図の種類ごとの読み上げ名。後続の図種は、ここへ 1 行足して使う。
const KINDS = {
  flow: "流れ図",
  story: "ストーリー図",
  states: "状態遷移図",
  decision: "判断図",
} as const;
type DiagramKind = keyof typeof KINDS;
type Box4 = { x: number; y: number; width: number; height: number };

// 見た目の規則: 図ごとの検査。ノード数・枠の重なり・矢印の交差は、図を組み立てるときに集め、図の枠で検査する。
const MAX_READABLE_NODES = 9;
const figureWarnings: string[] = [];
const drawn: { nodes: Box4[]; edges: { x: number; y: number }[][] } = { nodes: [], edges: [] };
const turn = (a: { x: number; y: number }, b: typeof a, c: typeof a) =>
  Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
const crosses = (p: { x: number; y: number }[], q: typeof p) =>
  p.slice(1).some((p1, i) =>
    q.slice(1).some((q1, j) => {
      const [p0, q0] = [p[i], q[j]];
      return turn(p0, p1, q0) * turn(p0, p1, q1) < 0 && turn(q0, q1, p0) * turn(q0, q1, p1) < 0;
    }),
  );
const overlaps = (a: Box4, b: Box4) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
function checkFigure(label: string) {
  const { nodes, edges } = drawn;
  const warn = (msg: string) => figureWarnings.push(`警告 ${label}: ${msg}`);
  if (nodes.length > MAX_READABLE_NODES)
    warn(
      `${MAX_READABLE_NODES} ノードを超えています（${nodes.length} ノード）。図を分けてください`,
    );
  const pairs = <T>(xs: T[]) => xs.flatMap((a, i) => xs.slice(i + 1).map((b): [T, T] => [a, b]));
  const hit = pairs(nodes).filter(([a, b]) => overlaps(a, b)).length;
  if (hit) warn(`ノードの枠が重なっています（${hit} 組）`);
  const cross = pairs(edges).filter(([a, b]) => crosses(a, b)).length;
  if (cross) warn(`矢印が交差しています（${cross} 組）`);
  drawn.nodes = [];
  drawn.edges = [];
}

// 図の枠。外形（viewBox）は呼び出し側が全ノード・辺・ラベルから計算して渡す。alt は図と同じ内容の
// 文章か表の HTML で、図の直後に併記する（流れ図は本文の手順リストが担うので渡さない）。
function figureSvg(
  kind: DiagramKind,
  name: string,
  id: string,
  size: Box4,
  body: string,
  caption: string,
  alt = "",
) {
  const [x, y, W, H] = [size.x, size.y, size.width, size.height].map((v) => num(name, v));
  const readout = `${esc(name)}の${KINDS[kind]}`;
  checkFigure(`図「${readout}」`);
  return (
    `<figure class="flow"><div class="diagram" tabindex="0" role="region" aria-label="${readout}（スクロールできます）">` +
    `<svg role="img" aria-labelledby="${id}-title" viewBox="${x} ${y} ${W} ${H}" width="${W}" height="${H}" font-size="${PX}">` +
    `<title id="${id}-title">${readout}</title>${body}</svg></div><figcaption>${esc(caption)}</figcaption>${alt}</figure>`
  );
}

const firstLast = (steps: Step[]) =>
  `最初は「${steps[0].text}」、最後は「${steps[steps.length - 1].text}」です。`;

// flow の手順を上から下へ並べた SVG を返す。配置できなければ例外（呼び出し側が生成を止める）。
function flowDiagram(name: string, steps: Step[], id: string) {
  if (steps.length > MAX_STEPS)
    layoutFail(name, `手順が ${MAX_STEPS} 件を超え、単純フローとして配置できません`);
  const graph = new dagre.graphlib.Graph();
  graph.setGraph({
    rankdir: "TB",
    nodesep: 24,
    ranksep: 36,
    marginx: 16,
    marginy: 16,
  });
  graph.setDefaultEdgeLabel(() => ({}));
  const boxes = steps.map((s, i) => {
    const box = stepBox(s, i);
    graph.setNode(`n${i}`, { width: box.width, height: box.height });
    if (i) graph.setEdge(`n${i - 1}`, `n${i}`);
    return box;
  });
  try {
    dagre.layout(graph);
  } catch (e) {
    layoutFail(name, (e as Error).message);
  }
  const nodes = boxes.map((box, i) => {
    const pos = graph.node(`n${i}`);
    return nodeSvg(name, box, {
      ...pos,
      x: pos.x - pos.width / 2,
      y: pos.y - pos.height / 2,
    });
  });
  const edges = steps
    .slice(1)
    .map((_, i) => edgeSvg(name, graph.edge(`n${i}`, `n${i + 1}`).points));
  const caption = `この図は ${steps.length} 件の手順を上から下へ順に示します。${firstLast(steps)}`;
  const { width = NaN, height = NaN } = graph.graph(); // 未設定は num() が配置失敗にする
  return figureSvg(
    "flow",
    name,
    id,
    { x: 0, y: 0, width, height },
    edges.join("") + nodes.join(""),
    caption,
  );
}

// ---- 入れ子の流れ図（ELK.js） ----
const MAX_GROUP_DEPTH = 4;
type ElkNode = {
  id: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  children?: ElkNode[];
  edges?: ElkEdge[];
  layoutOptions?: Record<string, string>;
};
type ElkEdge = {
  id: string;
  sources: string[];
  targets: string[];
  labels?: {
    id: string;
    text?: string;
    x?: number;
    y?: number;
    width: number;
    height: number;
  }[];
  sections?: {
    startPoint: { x: number; y: number };
    bendPoints?: { x: number; y: number }[];
    endPoint: { x: number; y: number };
  }[];
};

// ELK.js は入れ子のフローと、後続の図種を描くときだけ読む。生成の 1 回の実行で 1 回だけ初期化して使い回す。
// 同期実行の worker は `self` があると worker 側として動いてしまう（Bun は `self` を持つ）ため、
// 読み込み中だけ `self` を隠す。
type Elk = { layout(g: object): Promise<object> };
let elkInstance: Promise<Elk> | undefined;
const elk = () => (elkInstance ??= initElk());
async function initElk(): Promise<Elk> {
  const g = globalThis as { self?: unknown };
  const saved = g.self;
  g.self = undefined;
  try {
    const { default: Api } = await import("../vendor/elk-api.js");
    const { Worker } = await import("../vendor/elk-worker.min.js");
    return new Api({ workerFactory: (url: string) => new Worker(url) });
  } finally {
    g.self = saved;
  }
}

// ELK.js で配置する図の共通部分。後続の図種は、ノード（枠の寸法つき）・区分の枠・ラベル付きの辺を渡す。
// 同じ 2 ノードの間の複数の辺と自己ループも、辺ごとの ID で欠落なく描く。配置できなければ例外。
const MAX_DIAGRAM_NODES = 30;
const MAX_DIAGRAM_EDGES = 60;
const PAD = 16;
type DiagramEdge = { from: string; to: string; label?: string };
async function elkFigure(
  kind: DiagramKind,
  name: string,
  id: string,
  d: {
    root: ElkNode; // children は区分（groups）とノードの木。edges は渡さない
    boxes: Map<string, Box>; // ノード ID -> 枠の寸法と文言
    groups: Map<string, string>; // 区分 ID -> 枠の見出し
    edges: DiagramEdge[];
    caption: string;
    alt?: string;
  },
) {
  if (d.boxes.size > MAX_DIAGRAM_NODES)
    layoutFail(name, `ノードが ${MAX_DIAGRAM_NODES} 個を超え、配置できません`);
  if (d.edges.length > MAX_DIAGRAM_EDGES)
    layoutFail(name, `辺が ${MAX_DIAGRAM_EDGES} 本を超え、配置できません`);
  const labels = d.edges.map((e) => (e.label ? wrap(e.label, 160) : undefined));
  d.root.edges = d.edges.map((e, i) => ({
    id: `e${i}`,
    sources: [e.from],
    targets: [e.to],
    ...(labels[i]
      ? {
          labels: [
            {
              id: `l${i}`,
              text: e.label,
              width: Math.max(...labels[i]!.map(textWidth)) + 8,
              height: labels[i]!.length * 20,
            },
          ],
        }
      : {}),
  }));
  let laid: ElkNode;
  try {
    laid = (await (await elk()).layout(d.root)) as ElkNode;
  } catch (e) {
    return layoutFail(name, (e as Error).message);
  }
  const found = new Map<string, ElkNode>();
  const collect = (n: ElkNode) => {
    found.set(n.id, n);
    n.children?.forEach(collect);
  };
  collect(laid);
  const at = (nid: string) => found.get(nid) ?? layoutFail(name, "配置結果に枠がありません");
  // 外形は、配置結果の全体の大きさではなく、描くものすべて（枠・辺・ラベル）から計算し直す。
  let [x0, y0, x1, y1] = [0, 0, num(name, laid.width), num(name, laid.height)];
  const grow = (x: number, y: number, w = 0, h = 0) => {
    [x0, y0] = [Math.min(x0, x - PAD), Math.min(y0, y - PAD)];
    [x1, y1] = [Math.max(x1, x + w + PAD), Math.max(y1, y + h + PAD)];
  };
  const frames = [...d.groups]
    .map(([gid, label]) => {
      const n = at(gid);
      const [x, y, w, h] = [n.x, n.y, n.width, n.height].map((v) => num(name, v));
      grow(x, y, w, h);
      return `<g class="group"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10"/><text x="${num(name, x + 12)}" y="${num(name, y + 22)}" font-weight="bold">${esc(label)}</text></g>`;
    })
    .join("");
  const nodes = [...d.boxes].map(([nid, box]) => {
    const n = at(nid) as Required<ElkNode>;
    grow(n.x, n.y, n.width, n.height);
    return nodeSvg(name, box, n);
  });
  const laidEdges = new Map((laid.edges ?? []).map((e) => [e.id, e]));
  const edges = d.edges.map((_, i) => {
    const e = laidEdges.get(`e${i}`);
    const sec = e?.sections?.[0];
    if (!e || !sec) return layoutFail(name, "配置結果に矢印の経路がありません");
    const pts = [sec.startPoint, ...(sec.bendPoints ?? []), sec.endPoint];
    pts.forEach((pt) => grow(pt.x, pt.y));
    const lab = e.labels?.[0];
    let text = "";
    if (lab && labels[i]) {
      const [lx, ly, lw, lh] = [lab.x, lab.y, lab.width, lab.height].map((v) => num(name, v));
      grow(lx, ly, lw, lh);
      text = labels[i]!.map(
        (l, j) =>
          `<text x="${num(name, lx + 4)}" y="${num(name, ly + 15 + j * 20)}" paint-order="stroke" stroke="var(--bg)" stroke-width="4">${esc(l)}</text>`,
      ).join("");
    }
    return edgeSvg(name, pts) + text;
  });
  return figureSvg(
    kind,
    name,
    id,
    { x: x0, y: y0, width: x1 - x0, height: y1 - y0 },
    frames + edges.join("") + nodes.join(""),
    d.caption,
    d.alt,
  );
}

// 入れ子の業務区分（group）を持つ flow を、区分の枠で囲んだ SVG にする。配置できなければ例外。
async function nestedFlowDiagram(name: string, steps: Step[], id: string) {
  if (steps.length > MAX_STEPS) layoutFail(name, `手順が ${MAX_STEPS} 件を超え、配置できません`);
  if (steps.some((s) => (s.group?.length ?? 0) > MAX_GROUP_DEPTH))
    layoutFail(name, `業務区分の入れ子が ${MAX_GROUP_DEPTH} 段を超え、配置できません`);
  const boxes = new Map(steps.map((s, i) => [`n${i}`, stepBox(s, i)]));
  const root: ElkNode = {
    id: "root",
    children: [],
    layoutOptions: elkLayout("DOWN", 24, 36, true),
  };
  const groups = new Map<string, string>();
  const edges: DiagramEdge[] = [];
  // 同じ区分でも、手順が連続している間だけ 1 つの枠にする。離れた手順を 1 枠へ集めると、
  // 区分をまたいで往復する流れで矢印が枠の外を大きく迂回し、上から下への順に読めなくなる。
  const live: { label: string; node: ElkNode }[] = [];
  const parentOf = (path: string[]): ElkNode => {
    let common = 0;
    while (common < live.length && common < path.length && live[common].label === path[common])
      common++;
    live.length = common;
    for (const label of path.slice(common)) {
      const node: ElkNode = {
        id: `g${groups.size}`,
        children: [],
        layoutOptions: {
          "elk.padding": "[top=32,left=12,bottom=12,right=12]",
          "elk.nodeSize.constraints": "MINIMUM_SIZE",
          "elk.nodeSize.minimum": `(${textWidth(label) + 24},40)`,
        },
      };
      groups.set(node.id, label);
      (live.at(-1)?.node ?? root).children!.push(node);
      live.push({ label, node });
    }
    return live.at(-1)?.node ?? root;
  };
  steps.forEach((s, i) => {
    parentOf(s.group ?? []).children!.push({
      id: `n${i}`,
      width: boxes.get(`n${i}`)!.width,
      height: boxes.get(`n${i}`)!.height,
    });
    if (i) edges.push({ from: `n${i - 1}`, to: `n${i}` });
  });
  const names = [...new Set(steps.flatMap((s) => s.group ?? []))];
  const caption = `この図は ${steps.length} 件の手順を、業務区分（${names.join("、")}）の枠で囲んで上から下へ順に示します。入れ子の区分は外側の枠の中に内側の枠が入ります。${firstLast(steps)}`;
  return elkFigure("flow", name, id, { root, boxes, groups, edges, caption });
}

// ストーリー図。左に「誰が」、右に「どの機能を」を区分の枠で並べ、目的を辺のラベルにする。
// 同じ利用者・同じ機能は 1 つの枠にまとめる。配置できなければ例外。
async function storyDiagram(
  title: string,
  stories: View["stories"],
  id: string,
  cite: (c: { evidence?: Evidence[] }) => string,
) {
  const whos = [...new Set(stories.map((s) => s.who))];
  const feats = [...new Set(stories.flatMap((s) => s.features))];
  const boxes = new Map<string, Box>();
  const box = (text: string) => boxOf(text, 200);
  const group = (gid: string, label: string, ids: string[], texts: string[]): ElkNode => ({
    id: gid,
    layoutOptions: {
      "elk.padding": "[top=32,left=12,bottom=12,right=12]",
      "elk.nodeSize.constraints": "MINIMUM_SIZE",
      "elk.nodeSize.minimum": `(${textWidth(label) + 24},40)`,
    },
    children: ids.map((nid, i) => {
      const b = box(texts[i]);
      boxes.set(nid, b);
      return { id: nid, width: b.width, height: b.height };
    }),
  });
  const root: ElkNode = {
    id: "root",
    layoutOptions: elkLayout("RIGHT", 24, 60, true),
    children: [
      group(
        "gw",
        "誰が",
        whos.map((_, i) => `w${i}`),
        whos,
      ),
      group(
        "gf",
        "どの機能を",
        feats.map((_, i) => `f${i}`),
        feats,
      ),
    ],
  };
  const groups = new Map([
    ["gw", "誰が"],
    ["gf", "どの機能を"],
  ]);
  const edges = stories.flatMap((s) =>
    s.features.map((f) => ({
      from: `w${whos.indexOf(s.who)}`,
      to: `f${feats.indexOf(f)}`,
      label: s.purpose,
    })),
  );
  const caption = `この図は ${stories.length} 件のストーリーを、誰が（左）、どの機能を（右）、何のために（矢印の文字）の順に示します。`;
  return elkFigure("story", title, id, {
    root,
    boxes,
    groups,
    edges,
    caption,
    alt: storyList(stories, cite),
  });
}
const storyList = (stories: View["stories"], cite: (c: { evidence?: Evidence[] }) => string) =>
  `<ul>${stories.map((s) => `<li>${esc(s.who)}が、${esc(s.purpose)}、${s.features.map((f) => `「${esc(f)}」`).join("、")}を使います。${cite(s)}</li>`).join("")}</ul>`;

// ---- 状態遷移図（ELK.js） ----
type StatesView = NonNullable<View["current"][number]["states"]>;
async function stateDiagram(name: string, s: StatesView, id: string, table: string) {
  const boxes = new Map(
    s.names.map((n, i): [string, Box] => {
      const body = wrap(n, 200);
      if (n === s.initial) body.push("（初期状態）");
      return [`s${i}`, { ...sized(body), initial: n === s.initial }];
    }),
  );
  const nid = (n: string) => `s${s.names.indexOf(n)}`;
  const root: ElkNode = {
    id: "root",
    children: [...boxes].map(([bid, b]) => ({
      id: bid,
      width: b.width,
      height: b.height,
    })),
    layoutOptions: elkLayout("DOWN", 40, 56),
  };
  const edges = s.transitions.map((t) => ({
    from: nid(t.from),
    to: nid(t.to),
    label: t.operation,
  }));
  const caption = `この図は ${s.names.length} 個の状態と ${s.transitions.length} 件の遷移を示します。初期状態は「${s.initial}」で、二重の枠で表します。矢印の文字は、状態を移す操作です。`;
  return elkFigure("states", name, id, {
    root,
    boxes,
    groups: new Map(),
    edges,
    caption,
    alt: table,
  });
}

// 判断図。質問と結果は「質問:」「対応:」の語頭で、色や形に頼らず区別する。選択肢は辺のラベルにする。
type ViewDecision = {
  question?: string;
  result?: string;
  options: { label: string; next: number }[];
  evidence?: Evidence[];
}[];
async function decisionDiagram(
  name: string,
  nodes: ViewDecision,
  id: string,
  cite: (c: { evidence?: Evidence[] }) => string,
) {
  const boxes = new Map(
    nodes.map((n, i) => {
      return [
        `n${i}`,
        boxOf(n.question !== undefined ? `質問: ${n.question}` : `対応: ${n.result}`, 280),
      ];
    }),
  );
  const root: ElkNode = {
    id: "root",
    children: nodes.map((_, i) => ({
      id: `n${i}`,
      width: boxes.get(`n${i}`)!.width,
      height: boxes.get(`n${i}`)!.height,
    })),
    layoutOptions: elkLayout("DOWN", 24, 48),
  };
  const edges: DiagramEdge[] = nodes.flatMap((n, i) =>
    n.options.map((o) => ({ from: `n${i}`, to: `n${o.next}`, label: o.label })),
  );
  const outline = (i: number): string => {
    const n = nodes[i];
    if (n.question === undefined) return `対応: ${esc(n.result ?? "")}${cite(n)}`;
    return `質問: ${esc(n.question)}${cite(n)}<ul>${n.options
      .map((o) => `<li>「${esc(o.label)}」の場合: ${outline(o.next)}</li>`)
      .join("")}</ul>`;
  };
  const count = nodes.filter((n) => n.question !== undefined).length;
  const caption =
    nodes[0].question === undefined
      ? "この図は、取るべき対応を示す図です。"
      : `この図は ${count} 件の質問への答えを選んで進み、取るべき対応にたどり着く流れを示します。最初の質問は「${nodes[0].question}」です。`;
  return elkFigure("decision", name, id, {
    root,
    boxes,
    groups: new Map(),
    edges,
    caption,
    alt: `<ul>${`<li>${outline(0)}</li>`}</ul>`,
  });
}

// 作成者が書いた 1 文のキャプションで、自動で作った説明文を置き換える。
const captioned = (figure: string, custom?: string) =>
  custom
    ? figure.replace(
        /<figcaption>[\s\S]*?<\/figcaption>/,
        () => `<figcaption>${esc(custom)}</figcaption>`,
      )
    : figure;

// 用語の位置。語の端が英数字なら、別の英単語の途中（paid の id など）には一致させない。
function termAt(text: string, term: string): number {
  const before = /^[A-Za-z0-9]/.test(term) ? "(?<![A-Za-z0-9])" : "";
  const after = /[A-Za-z0-9]$/.test(term) ? "(?![A-Za-z0-9])" : "";
  return text.search(new RegExp(before + escRe(term) + after));
}

// 用語は、本文で最初に現れる所で意味を添える。図・目次・見出し・用語集は除く。
function defineTerms(html: string, glossary: View["glossary"]) {
  const terms = [...glossary].sort((a, b) => b.term.length - a.term.length);
  const done = new Set<string>();
  const SKIP = /^(svg|nav|h[1-4]|title|style|summary|code|dt|dd)$/;
  let skip = 0;
  let glossaryAt = html.indexOf('<section id="glossary"');
  if (glossaryAt < 0) glossaryAt = html.length;
  let offset = 0;
  return html
    .split(/(<[^>]*>)/)
    .map((tok) => {
      const at = offset;
      offset += tok.length;
      if (tok.startsWith("<")) {
        const m = /^<(\/?)([a-z0-9]+)/i.exec(tok);
        if (m && SKIP.test(m[2]!.toLowerCase())) skip += m[1] ? -1 : 1;
        return tok;
      }
      if (skip > 0 || at >= glossaryAt) return tok;
      // 実体参照（&amp; など）の中に一致させないため、復号した文字列で照合し、出すときにエスケープする。
      let rest = tok
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&amp;/g, "&");
      let out = "";
      let found = false;
      while (rest) {
        const next = terms
          .filter((t) => !done.has(t.term))
          .map((t) => ({ t, i: termAt(rest, t.term) }))
          .filter((x) => x.i >= 0)
          .sort((a, b) => a.i - b.i)[0];
        if (!next) break;
        found = true;
        done.add(next.t.term);
        out += `${esc(rest.slice(0, next.i))}${esc(next.t.term)}<span class="def">（${esc(next.t.meaning)}）</span>`;
        rest = rest.slice(next.i + next.t.term.length);
      }
      return found ? out + esc(rest) : tok;
    })
    .join("");
}

async function render(v: View, format: Format): Promise<string> {
  drawn.nodes = [];
  drawn.edges = [];
  // 図は、手順を持つ機能ごとに出現順の連番 ID（dg1, dg2, ...）で先に配置する。内部 ID は読者向けの
  // 文字列（機能名・識別子）と分離し、public の漏洩検査と短い識別子の衝突を起こさない。
  // group を持つ flow だけ ELK.js（非同期）、それ以外は Dagre で配置する。
  const internal = v.audience === "internal";
  const evidenceHtml = (cited: { evidence?: Evidence[] }) =>
    !internal || !cited.evidence
      ? ""
      : `<details><summary>根拠を表示</summary><ul>${cited.evidence
          .map(
            (e) =>
              `<li><code>${esc(e.id)}</code> ${esc(KIND_LABEL[e.kind])}${v.baseline ? (e.version === "baseline" ? "（比較元）" : "（対象版）") : ""}${e.path ? ` ${esc(e.path)}` : ""}${e.symbol ? ` <code>${esc(e.symbol)}</code>` : ""}${e.commit ? ` @<code>${esc(e.commit)}</code>` : ""}${e.note ? ` - ${esc(e.note)}` : ""}</li>`,
          )
          .join("")}</ul></details>`;
  const figures = new Map<unknown, string>();
  // document の本文は現行の項目だけ。提案は図なしの平文で巻末に出すので、図を作らない。
  const shown = format === "document" ? v.current : [...v.current, ...v.proposed];
  for (const f of shown) {
    if (f.decision)
      figures.set(
        f.decision,
        captioned(
          await decisionDiagram(f.name, f.decision, `dg${figures.size + 1}`, (c) =>
            evidenceHtml(c),
          ),
          f.decisionCaption,
        ),
      );
    const steps = f.flow.filter((x): x is Exclude<typeof x, typeof GAP> => !("gap" in x));
    // 確認済みの手順の間に外れた手順があれば、完全な順序を示せないので流れ図は出さない。
    if (!steps.length || f.flow.some((x, i) => "gap" in x && i > 0 && i < f.flow.length - 1))
      continue;
    const id = `dg${figures.size + 1}`;
    figures.set(
      f,
      captioned(
        steps.some((step) => "group" in step)
          ? await nestedFlowDiagram(f.name, steps, id)
          : flowDiagram(f.name, steps, id),
        f.flowCaption,
      ),
    );
  }
  // 状態遷移図は、図と同じ内容の遷移表を併記する。内部 ID は st1, st2, ...。
  const stateFigs = new Map<unknown, string>();
  for (const f of shown) {
    if (!f.states) continue;
    const table = `<table><caption>${esc(f.name)}の遷移表</caption><thead><tr><th scope="col">遷移元</th><th scope="col">操作</th><th scope="col">遷移先</th>${internal ? '<th scope="col">根拠</th>' : ""}</tr></thead><tbody>${f.states.transitions
      .map(
        (t) =>
          `<tr><td>${esc(t.from)}</td><td>${esc(t.operation)}</td><td>${esc(t.to)}</td>${internal ? `<td>${evidenceHtml(t)}</td>` : ""}</tr>`,
      )
      .join("")}</tbody></table>`;
    stateFigs.set(
      f,
      captioned(
        await stateDiagram(f.name, f.states, `st${stateFigs.size + 1}`, table),
        f.statesCaption,
      ),
    );
  }
  const storyHtml = v.stories.length
    ? `<section id="stories"><h2><a href="#stories">ストーリー</a></h2>${captioned(await storyDiagram(v.title, v.stories, "dgs", evidenceHtml), v.storiesCaption)}</section>`
    : "";
  const contents: { id: string; label: string; status?: string }[] = [
    ...(v.baseline ? [{ id: "changes", label: "前回からの変更点" }] : []),
    { id: "scope", label: "調査範囲" },
    ...(v.stories.length ? [{ id: "stories", label: "ストーリー" }] : []),
    ...v.current.map((f, i) => ({
      id: `feature-${i + 1}`,
      label: f.name,
      status: AVAIL_LABEL[f.availability],
    })),
    ...(v.conflicts.length ? [{ id: "conflicts", label: "コードと業務判断の食い違い" }] : []),
    { id: "unconfirmed", label: "確認できていない事項" },
    { id: "glossary", label: "用語集" },
  ];
  const docContents = [
    { id: "scope", label: "対象と調査範囲" },
    { id: "feature-list", label: "機能一覧" },
    { id: "features", label: "機能ごとの要件" },
    { id: "glossary", label: "用語" },
    ...(v.conflicts.length ? [{ id: "conflicts", label: "コードと業務判断の食い違い" }] : []),
    ...(v.proposed.length ? [{ id: "proposed", label: "提案（未提供）" }] : []),
    { id: "unconfirmed", label: "確認できていない事項" },
  ];
  const chosen: { id: string; label: string; status?: string }[] =
    format === "document" ? docContents : contents;
  // 目次と飛び先の対応を CSS だけで示す。
  const tocSelectors = chosen.map(({ id }) => `body:has(#${id}:target) nav a[href="#${id}"]`);
  const current = `${tocSelectors.join(",")}{font-weight:700;border-left:4px solid var(--accent);padding-left:.4rem}`;
  type F = (typeof v.current)[number];
  type C = Exclude<F["flow"][number], typeof GAP>;
  const list = (tag: "ol" | "ul", items: (C | typeof GAP)[]) =>
    items.length
      ? `<${tag}>${items.map((item) => ("gap" in item ? `<li>${esc(item.text)}</li>` : `<li>${"group" in item ? `<span class="muted">［${esc((item as { group: string[] }).group.join(" / "))}］</span>` : ""}${esc(item.text)}${evidenceHtml(item)}</li>`)).join("")}</${tag}>`
      : "";
  const section = (label: string, items: C[]) =>
    items.length ? `<h4>${label}</h4>${list("ul", items)}` : "";
  const feature = (f: F, id: string) =>
    `<section id="${id}"><h3><a href="#${id}">${esc(f.name)}</a><span class="badge">${AVAIL_LABEL[f.availability]}</span></h3><p>${esc(f.purpose)}</p>` +
    (f.held ? `<h4>必要な対応</h4><p>${HELD_ACTION}</p>` : section("必要な対応", f.actions)) +
    section("条件", f.conditions) +
    section("制約", f.constraints) +
    (f.operations.length
      ? `<h4>画面上の表記</h4><ul>${f.operations.map((o) => `<li>${esc(o)}</li>`).join("")}</ul>`
      : "") +
    (f.flow.length
      ? `<h4>通常の流れ</h4>${list("ol", f.flow)}${section("例外", f.exceptions)}<h4>流れ図</h4>${figures.get(f) ?? `<p>確認できていない手順が途中にあるため、流れ図は出しません。${GAP_POINTER}</p>`}`
      : `<h4>通常の流れ</h4><p>確認できた手順はありません。巻末の「確認できていない事項」を参照してください。</p>${section("例外", f.exceptions)}`) +
    (stateFigs.has(f) ? `<h4>状態遷移図</h4>${stateFigs.get(f)}` : "") +
    (f.decision ? `<h4>判断図</h4>${figures.get(f.decision)}` : "") +
    "</section>";
  const ver = `${v.version.name ? `${esc(v.version.name)} / ` : ""}確認日 ${esc(v.version.confirmedOn)}`;
  const changes = v.baseline
    ? `<section id="changes"><h2><a href="#changes">前回からの変更点</a></h2><p class="muted">比較元: ${v.baseline.name ? `${esc(v.baseline.name)} / ` : ""}確認日 ${esc(v.baseline.confirmedOn)}${internal && v.baseline.commit ? ` / コミット <code>${esc(v.baseline.commit)}</code>` : ""}</p>${v.changes.length ? "" : "<p>確認できた変更点はありません。</p>"}${v.changes
        .map(
          (change) =>
            `<div class="box"><h3>${esc(change.feature)}<span class="badge">${STATUS_LABEL[change.status]}</span></h3><ul><li>誰に何が変わるか: ${esc(change.who)} ${esc(change.summary)}</li><li>必要な対応: ${esc(change.action)}</li></ul>${evidenceHtml(change)}</div>`,
        )
        .join("")}</section>`
    : "";
  const toc = chosen
    .map(
      ({ id, label, status }) =>
        `<li><a href="#${id}">${esc(label)}</a>${status ? `<span class="badge">${status}</span>` : ""}</li>`,
    )
    .join("");
  const conflicts = v.conflicts.length
    ? `<section id="conflicts"><h2><a href="#conflicts">コードと業務判断の食い違い</a></h2>${v.conflicts
        .map(
          (conflict) =>
            `<div class="box"><strong>注意</strong><p>${esc(conflict.summary)}</p><ul><li>コード: ${esc(conflict.code.text)}${evidenceHtml(conflict.code)}</li><li>業務判断: ${esc(conflict.decision.text)}${evidenceHtml(conflict.decision)}</li></ul></div>`,
        )
        .join("")}</section>`
    : "";
  const proposed = v.proposed.length
    ? `<section id="proposed"><h2><a href="#proposed">提案（現行の機能ではありません）</a></h2>${v.proposed.map((f, i) => feature(f, `proposed-${i + 1}`)).join("")}</section>`
    : "";
  const notInv = v.scope.notInvestigated.length
    ? `<ul>${v.scope.notInvestigated.map((s) => `<li>${esc(s)}</li>`).join("")}</ul>`
    : "<p>未調査として宣言された機能はありません。</p>";
  if (format === "document") {
    const rows = v.current
      .map((f, i) => {
        const change = v.changes.find((c) => c.feature === f.name);
        const diff = !v.baseline ? "比較なし" : change ? STATUS_LABEL[change.status] : "記載なし";
        const cells = [
          featureId(f, i),
          f.category ?? "未分類",
          f.availability === "available" ? f.name : `${f.name}（${AVAIL_LABEL[f.availability]}）`,
          f.purpose,
          f.audience ?? "未指定",
          diff,
        ];
        return `<tr>${cells.map((c, j) => (j === 2 ? `<td><a href="#feature-${i + 1}">${esc(c)}</a></td>` : `<td>${esc(c)}</td>`)).join("")}</tr>`;
      })
      .join("");
    const heads = ["機能 ID", "機能分類", "機能名", "機能概要", "利用者区分", "現状との差異"];
    const docFeature = (f: F, id: string) =>
      `<section id="${id}"><h3><a href="#${id}">${esc(f.name)}</a>${f.availability === "available" ? "" : `<span class="badge">${AVAIL_LABEL[f.availability]}</span>`}</h3><p>${esc(f.purpose)}</p>` +
      (f.held ? `<h4>必要な対応</h4><p>${HELD_ACTION}</p>` : section("必要な対応", f.actions)) +
      section("条件", f.conditions) +
      section("制約", f.constraints) +
      (f.operations.length
        ? `<h4>画面上の表記</h4><ul>${f.operations.map((o) => `<li>${esc(o)}</li>`).join("")}</ul>`
        : "") +
      (f.flow.length
        ? `<h4>通常の流れ</h4>${list("ol", f.flow)}${section("例外", f.exceptions)}<h4>流れ図</h4>${figures.get(f) ?? `<p>確認できていない手順が途中にあるため、流れ図は出しません。${GAP_POINTER}</p>`}`
        : `<h4>通常の流れ</h4><p>確認できた手順はありません。巻末の「確認できていない事項」を参照してください。</p>${section("例外", f.exceptions)}`) +
      (stateFigs.has(f) ? `<h4>状態遷移図</h4>${stateFigs.get(f)}` : "") +
      (f.decision ? `<h4>判断図</h4>${figures.get(f.decision)}` : "") +
      `<h4>受入条件</h4>${
        f.examples.length
          ? `<ul>${f.examples.map((x) => `<li>${esc(x.title)}とき、${esc(x.expected)}</li>`).join("")}</ul>`
          : "<p>未確定</p>"
      }</section>`;
    const plain = (f: F) =>
      `<h3>${esc(f.name)}</h3><p>${esc(f.purpose)}</p>${f.flow.length ? list("ol", f.flow) : ""}`;
    return defineTerms(
      `<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(v.title)}</title><style>${CSS}${current}table{border-collapse:collapse;width:100%}th,td{border:1px solid var(--line);padding:.375rem .5rem;text-align:left;vertical-align:top}</style></head>
<body><a class="skip" href="#main">本文へ移動</a><main id="main" tabindex="-1">
<header><h1>${esc(v.title)}</h1><p>${esc(v.summary)}</p>
<p class="muted">対象版: ${ver}</p></header>
${v.overview.length ? `<section id="overview" aria-labelledby="overview-heading"><h2 id="overview-heading">この文書でわかること</h2><ul>${v.overview.map((o) => `<li>${esc(o)}</li>`).join("")}</ul></section>` : ""}
${chosen.length >= 4 ? `<nav aria-labelledby="contents-heading"><h2 id="contents-heading">目次</h2><ul>${toc}</ul></nav>` : ""}
<section id="scope"><h2><a href="#scope">1. 対象と調査範囲</a></h2><h3>調査した機能</h3><ul>${v.scope.investigated.map((x) => `<li>${esc(x)}</li>`).join("")}</ul><h3>未調査</h3>${notInv}</section>
<section id="feature-list"><h2><a href="#feature-list">2. 機能一覧</a></h2><table id="feature-table"><caption>現行の機能の一覧</caption><thead><tr>${heads.map((h) => `<th scope="col">${h}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table></section>
<section id="features"><h2><a href="#features">3. 機能ごとの要件</a></h2>${v.current.map((f, i) => docFeature(f, `feature-${i + 1}`)).join("")}</section>
<section id="glossary"><h2><a href="#glossary">4. 用語</a></h2><dl>${v.glossary.map((entry) => `<dt>${esc(entry.term)}</dt><dd>${esc(entry.meaning)}</dd>`).join("")}</dl></section>
${conflicts}${v.proposed.length ? `<section id="proposed"><h2><a href="#proposed">提案（未提供）</a></h2><p>この節の内容は、現行の仕様ではありません。</p>${v.proposed.map(plain).join("")}</section>` : ""}
<section id="unconfirmed"><h2><a href="#unconfirmed">確認できていない事項</a></h2>${v.unconfirmed.length ? `<ul>${v.unconfirmed.map((u) => `<li>${esc(u)}</li>`).join("")}</ul>` : "<p>なし</p>"}</section>
</main></body></html>
`,
      v.glossary,
    );
  }
  return defineTerms(
    `<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(v.title)}</title><style>${CSS}${current}</style></head>
<body><a class="skip" href="#main">本文へ移動</a><main id="main" tabindex="-1">
<header><h1>${esc(v.title)}</h1><p>${esc(v.summary)}</p>
<p class="muted">対象版: ${ver}${internal && v.version.commit ? ` / コミット <code>${esc(v.version.commit)}</code>` : ""}</p></header>
${v.conflicts.length ? `<div class="box" id="conflict-notice"><strong>注意</strong><p>コードと業務判断の食い違いが ${v.conflicts.length} 件あります。詳しくは巻末の<a href="#conflicts">「コードと業務判断の食い違い」</a>を確認してください。</p></div>` : ""}
${v.overview.length ? `<section id="overview" aria-labelledby="overview-heading"><h2 id="overview-heading">このガイドでわかること</h2><ul>${v.overview.map((o) => `<li>${esc(o)}</li>`).join("")}</ul></section>` : ""}
${chosen.length >= 4 ? `<nav aria-labelledby="contents-heading"><h2 id="contents-heading">目次</h2><ul>${toc}</ul></nav>` : ""}
${changes}
<section id="scope"><h2><a href="#scope">調査範囲</a></h2><h3>調査した機能</h3><ul>${v.scope.investigated.map((s) => `<li>${esc(s)}</li>`).join("")}</ul><h3>未調査</h3>${notInv}</section>
${storyHtml}
<section id="features"><h2><a href="#features">機能</a></h2>${v.current.map((f, i) => feature(f, `feature-${i + 1}`)).join("")}</section>
${conflicts}${proposed}
<section id="unconfirmed"><h2><a href="#unconfirmed">確認できていない事項</a></h2>${v.unconfirmed.length ? `<ul>${v.unconfirmed.map((u) => `<li>${esc(u)}</li>`).join("")}</ul>` : "<p>なし</p>"}</section>
<section id="glossary"><h2><a href="#glossary">用語集</a></h2><dl>${v.glossary.map((entry) => `<dt>${esc(entry.term)}</dt><dd>${esc(entry.meaning)}</dd>`).join("")}</dl></section>
</main></body></html>
`,
    v.glossary,
  );
}

// ---- CLI ----
const usage = `使い方:
  product-guide validate <model.json>
  product-guide generate <model.json> --audience internal|public --out <出力親ディレクトリ>
  product-guide generate <model.json> --format document --out <出力親ディレクトリ>   （audience は public だけ）`;
// 比較元はモデルの baseline で指定する（CLI 引数では受けない）。
function fail(code: number, ...lines: string[]): never {
  console.error(lines.join("\n"));
  process.exit(code);
}

function load(path: string): Model {
  let json: Json;
  try {
    json = JSON.parse(readFileSync(path, "utf8"));
  } catch (e) {
    return fail(1, `${path}: モデルを読めません（${(e as Error).message}）`);
  }
  const { errors, warnings, model } = validate(json);
  if (warnings?.length) console.error(warnings.join("\n"));
  if (!model) return fail(1, ...errors);
  return model;
}

const [command, file, ...rest] = process.argv.slice(2);
if (command === "validate" && file && rest.length === 0) {
  load(file);
  console.log("ok");
} else if (command === "generate" && file) {
  const opts = new Map<string, string>();
  for (let i = 0; i < rest.length; i += 2) {
    const k = rest[i];
    if (
      (k !== "--audience" && k !== "--out" && k !== "--format") ||
      rest[i + 1] === undefined ||
      opts.has(k)
    )
      fail(2, `未対応または不正な引数: ${k}`, usage);
    opts.set(k, rest[i + 1]);
  }
  const format = FORMATS.find((f) => f === (opts.get("--format") ?? "wiki"));
  // document は読取専用の 1 種類だけ（internal の付録は作らない）。内部情報の走査は public と同じ。
  const audience =
    format === "document" && !opts.has("--audience")
      ? "public"
      : AUDIENCES.find((a) => a === opts.get("--audience"));
  const out = opts.get("--out");
  if (!format || !audience || !out || (format === "document" && audience !== "public"))
    fail(2, usage);
  const model = load(file);
  if (format === "document" && model.writingRules !== "2")
    fail(1, 'document 形式には、model.writingRules が "2" のモデルが必要です');
  const view = project(model, audience, format);
  let html = "";
  try {
    html = await render(view, format); // 図の配置失敗はここで止め、書込み前なので成果物は残らない。
    if (figureWarnings.length) console.error(figureWarnings.join("\n"));
  } catch (e) {
    fail(1, (e as Error).message);
  }
  if (audience === "public") {
    const found = leaks(model, view, html);
    if (found.length)
      fail(1, "public に出せない内部情報が見つかりました。成果物は作成しません。", ...found);
  }
  const parent = resolve(out);
  const dir = join(
    parent,
    `${model.target.commit}${model.baseline ? `-vs-${model.baseline.commit}` : ""}-${format === "document" ? "document" : audience}`,
  );
  // 親は描画と検査がすべて成功した後に作る。以降の失敗では、この実行が作った親を取り除く。
  // 取り除くのは、深い方から順に「空の」ディレクトリだけ。同時に動く別の実行が同じ親へ置いた成果物は消さない。
  let created: string | undefined;
  const cleanup = () => {
    if (!created) return;
    for (let p = parent; ; p = dirname(p)) {
      try {
        rmdirSync(p);
      } catch {
        return; // 空でない（他の成果物がある）か、既に無い。残す。
      }
      if (p === created) return;
    }
  };
  const cannotCreate = (e: unknown) => fail(1, `出力先を作成できません: ${(e as Error).message}`);
  try {
    created = mkdirSync(parent, { recursive: true });
  } catch (e) {
    cannotCreate(e);
  }
  try {
    mkdirSync(dir); // 既存なら EEXIST。強制上書きは提供しない。
  } catch (e) {
    cleanup();
    if ((e as NodeJS.ErrnoException).code === "EEXIST")
      fail(1, `出力先が既に存在します。上書きしません: ${basename(dir)}`);
    cannotCreate(e);
  }
  try {
    writeFileSync(join(dir, "index.html"), html, { flag: "wx" });
  } catch (e) {
    rmSync(dir, { recursive: true, force: true });
    cleanup();
    fail(1, `書込みに失敗しました: ${(e as Error).message}`);
  }
  console.log(join(dir, "index.html"));
} else fail(2, usage);
