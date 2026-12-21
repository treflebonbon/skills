export const KINDS = [
  "COMMAND",
  "EVENT",
  "POLICY",
  "READ_MODEL",
  "AGGREGATE",
  "ACTOR",
  "PROCESS",
];
export const ARCHITECTURE_KINDS = ["MODULE", "EXTERNAL"];
export const FLOW_KINDS = [
  "STAGE",
  "FAILURE_HANDLER",
  "RECOVERY",
  "BYPASS",
  "TERMINATION",
  "OUTSIDE_TYPED_ERROR",
];
const ALL_KINDS = new Set([...KINDS, ...ARCHITECTURE_KINDS, ...FLOW_KINDS]);
// drillInto: architecture node -> a node in its function-flow graph; flow node -> its business-flow node.
const DRILL_TARGETS = {
  ...Object.fromEntries(ARCHITECTURE_KINDS.map((k) => [k, FLOW_KINDS])),
  ...Object.fromEntries(FLOW_KINDS.map((k) => [k, KINDS])),
};
export const ORIGINS = {
  agreement: "業務上の合意",
  code: "コードで確認",
  inference: "AIの推測",
  proposal: "未検証の改善案",
};
export const RULE_KINDS = {
  INVARIANT: "不変条件",
  RULE: "業務ルール（一般）",
  TRANSITION: "状態遷移",
};
export const BOUNDARIES = {
  ADAPTER_INTEGRATION: "アダプター結合",
  DOMAIN: "ドメイン",
  FUNCTION: "関数",
  PORT_CONTRACT: "ポート契約",
  SLICE: "スライス",
};
export const RESULTS = {
  FAILED: "実行・失敗",
  MODEL_COUNTEREXAMPLE: "形式モデルで反例あり",
  MODEL_NO_COUNTEREXAMPLE: "形式モデルで反例なし",
  NOT_RUN: "未実行",
  PASSED: "実行・合格",
  READ: "読んだのみ",
  SKIPPED: "スキップ",
};
export const DECISIONS = {
  ADD: "追加",
  DECLINE: "不採用",
  DELETE: "削除",
  HOLD: "保留",
  KEEP: "維持",
  MERGE: "統合",
};
export const METHODS = {
  PROPERTY: "プロパティベーステスト",
  MBT: "モデルベーステスト",
  QUINT: "Quint",
  ALLOY: "Alloy",
  MUTATION: "ミューテーションテスト",
};
const views = ["current", "proposed"];
const VIEW_LABELS = { current: "現状", proposed: "改善案" };
const VERIFICATION_KEYS = [
  "rules",
  "existingTests",
  "verificationCandidates",
  "userStories",
];
// schemaVersion 5 requires userStories; older documents omit it.
const V5_ARRAYS = ["rules", "existingTests", "verificationCandidates"];
// Retired verification records use these entity names under view "verification".
const VERIFICATION_ENTITIES = {
  existingTests: "existingTest",
  rules: "rule",
  userStories: "userStory",
  verificationCandidates: "verificationCandidate",
};
// schemaVersion 2 documents carry no verification records; read them as empty.
export const verificationOf = (doc) =>
  Object.fromEntries(VERIFICATION_KEYS.map((key) => [key, doc[key] ?? []]));
export const rulesWithoutTests = (doc) => {
  const { rules, existingTests } = verificationOf(doc);
  const linked = new Set(existingTests.flatMap((test) => test.rules));
  return rules.filter(
    (r) => r.model === "current" && r.origin !== "proposal" && !linked.has(r.id)
  );
};
// Derived, never stored: tests keeping no rule (orphans), and tests sharing a rule,
// a boundary kind and a decided method (suspected duplicates). Shared by the HTML and Markdown.
export const testFindings = (existingTests) => {
  const groups = new Map();
  for (const t of existingTests) {
    for (const rule of t.method ? t.rules : []) {
      const key = JSON.stringify([rule, t.boundary.kind, t.method]);
      groups.set(key, [...(groups.get(key) ?? []), t]);
    }
  }
  return {
    duplicates: [...groups]
      .filter(([, tests]) => tests.length > 1)
      .map(([key, tests]) => {
        const [rule, boundary, method] = JSON.parse(key);
        return { boundary, method, rule, tests };
      }),
    isolated: existingTests.filter((t) => t.rules.length === 0),
  };
};
const object = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const text = (v) => typeof v === "string";
// Object.hasOwn stringifies its key, so ["PROPERTY"] would otherwise pass.
const oneOf = (labels, v) => text(v) && Object.hasOwn(labels, v);
const nonempty = (v) => text(v) && v.trim().length > 0;
const commitId = (v) => text(v) && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/iu.test(v);
const id = (v) => text(v) && /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/u.test(v);
const need = (condition, message) => {
  if (!condition) {
    throw new Error(message);
  }
};
const evidence = (items) => {
  need(Array.isArray(items), "根拠は配列で指定してください");
  for (const ref of items) {
    need(
      object(ref) &&
        nonempty(ref.path) &&
        nonempty(ref.symbol) &&
        commitId(ref.revision),
      "根拠にpath・symbol・完全なコミットIDのrevisionが必要です"
    );
    need(
      !ref.path.startsWith("/") && !ref.path.split("/").includes(".."),
      "根拠はリポジトリ相対パスで指定してください"
    );
    need(
      ref.line === undefined || (Number.isInteger(ref.line) && ref.line > 0),
      "根拠の行番号が不正です"
    );
  }
};
const provenance = (data) => {
  need(object(data) && oneOf(ORIGINS, data.origin), "根拠区分が不正です");
  evidence(data.evidence);
  need(
    data.origin !== "code" || data.evidence.length > 0,
    "コードで確認した要素には根拠が必要です"
  );
};
const validateNode = (node) => {
  need(
    nonempty(node.data.label) && ALL_KINDS.has(node.data.kind),
    "要素の名称・種別が不正です"
  );
  need(
    object(node.position) &&
      Number.isFinite(node.position.x) &&
      Number.isFinite(node.position.y),
    "要素の配置が不正です"
  );
  need(
    Number.isFinite(node.width) &&
      node.width >= 100 &&
      Number.isFinite(node.height) &&
      node.height >= 60,
    "要素のサイズが不正です"
  );
};
const validateDrillInto = (node, nodeKinds) => {
  const target = node.data.drillInto;
  if (target === undefined) {
    return;
  }
  const allowed = DRILL_TARGETS[node.data.kind];
  need(
    allowed && id(target) && allowed.includes(nodeKinds.get(target)),
    "ドリルダウン参照先が見つかりません"
  );
};
// Only explicitly ordered elements participate. Coordinates and array order are editorial.
export const orderedDiagrams = (graph) => {
  const process = [];
  const sequence = [];
  const stages = new Map();
  const business = new Map();
  const kinds = ["COMMAND", "EVENT", "READ_MODEL"];
  for (const node of graph.nodes) {
    const {
      kind,
      processStep: step,
      eventStage: stage,
      messageOrder,
    } = node.data;
    if (KINDS.includes(kind)) business.set(node.id, node.data);
    need(messageOrder === undefined, "messageOrder は関係に指定してください");
    if (step !== undefined) {
      need(
        kind === "PROCESS" &&
          object(step) &&
          [step.actor, step.input, step.output].every(nonempty) &&
          Number.isSafeInteger(step.order),
        "工程には PROCESS と順序・担当・入力・出力が必要です"
      );
      process.push(node);
    }
    if (stage !== undefined) {
      need(
        Number.isSafeInteger(stage) && stage > 0 && kinds.includes(kind),
        "イベントの段階と要素の種別が不正です"
      );
      if (!stages.has(stage)) {
        stages.set(stage, { COMMAND: [], EVENT: [], READ_MODEL: [] });
      }
      stages.get(stage)[kind].push(node);
    }
  }
  process.sort((a, b) => a.data.processStep.order - b.data.processStep.order);
  process.forEach((n, i) => {
    const step = n.data.processStep;
    need(step.order === i + 1, "工程順は 1 から連続させてください");
    need(
      !i || process[i - 1].data.processStep.output === step.input,
      "入力は前工程の出力と一致させてください"
    );
  });
  for (const edge of graph.edges) {
    need(
      edge.data.processStep === undefined && edge.data.eventStage === undefined,
      "工程と段階は要素に指定してください"
    );
    const source = business.get(edge.source);
    const target = business.get(edge.target);
    if (
      source?.eventStage !== undefined &&
      target?.eventStage !== undefined &&
      ((source.kind === "COMMAND" && target.kind === "EVENT") ||
        (source.kind === "EVENT" && target.kind === "READ_MODEL"))
    ) {
      need(
        source.eventStage === target.eventStage,
        `関係 ${edge.id} の ${edge.source} と ${edge.target} は同じ段階にしてください`
      );
    }
    if (edge.data.messageOrder === undefined) continue;
    need(
      source && target && edge.source !== edge.target && nonempty(edge.label),
      "送受信には異なる業務要素とメッセージが必要です"
    );
    need(
      Number.isSafeInteger(edge.data.messageOrder),
      "メッセージ順は整数で指定してください"
    );
    sequence.push(edge);
  }
  sequence.sort((a, b) => a.data.messageOrder - b.data.messageOrder);
  need(
    sequence.every((e, i) => e.data.messageOrder === i + 1),
    "メッセージ順は 1 から連続させてください"
  );
  const compareIds = (a, b) => (a === b ? 0 : a < b ? -1 : 1);
  const ordered = [...stages]
    .sort(([a], [b]) => a - b)
    .map(([stage, { COMMAND: commands, EVENT: events, READ_MODEL: reads }]) => {
      need(
        commands.length && events.length && reads.length,
        `段階 ${stage} に操作・イベント・参照モデルが必要です`
      );
      const operations = commands
        .sort((a, b) => compareIds(a.id, b.id))
        .map((command) => ({ command, branches: [] }));
      const sources = new Map(
        operations.map(({ command, branches }) => [command.id, branches])
      );
      const targets = new Map(reads.map((n) => [n.id, n]));
      const readCounts = new Map();
      // ID order keeps parallel branches stable without assigning them a time order.
      events
        .sort((a, b) => compareIds(a.id, b.id))
        .forEach((event) => {
          const triggers = graph.edges.filter(
            (e) => sources.has(e.source) && e.target === event.id
          );
          const links = graph.edges.filter(
            (e) => e.source === event.id && targets.has(e.target)
          );
          need(
            triggers.length > 0,
            `段階 ${stage} のイベント ${event.id} に操作からの関係が必要です`
          );
          need(
            links.length > 0,
            `段階 ${stage} のイベント ${event.id} に参照モデルへの関係が必要です`
          );
          links.sort((a, b) => compareIds(a.target, b.target));
          const projections = links.map((edge, i) => {
            const read = targets.get(edge.target);
            need(
              links[i - 1]?.target !== read.id,
              `段階 ${stage} のイベント ${event.id} から参照モデル ${read.id} への関係が重複しています`
            );
            readCounts.set(read.id, (readCounts.get(read.id) ?? 0) + 1);
            return { edge, read };
          });
          const seen = new Set();
          for (const trigger of triggers) {
            need(
              !seen.has(trigger.source),
              `段階 ${stage} の操作 ${trigger.source} からイベント ${event.id} への関係が重複しています`
            );
            seen.add(trigger.source);
            sources.get(trigger.source).push({
              trigger,
              event,
              projections,
              shared: triggers.length > 1,
            });
          }
        });
      for (const { command, branches } of operations) {
        need(
          branches.length > 0,
          `段階 ${stage} の操作 ${command.id} にイベントへの関係が必要です`
        );
      }
      for (const id of targets.keys()) {
        need(
          readCounts.has(id),
          `段階 ${stage} の ${id} はイベントから辿れない参照モデルです`
        );
      }
      return { stage, operations, eventCount: events.length, readCounts };
    });
  return { process, sequence, stages: ordered };
};
const validateGraph = (graph, view) => {
  need(
    object(graph) && Array.isArray(graph.nodes) && Array.isArray(graph.edges),
    `${view}にnodes・edgesが必要です`
  );
  const ids = new Set();
  for (const item of [...graph.nodes, ...graph.edges]) {
    need(
      object(item) && id(item.id) && !ids.has(item.id),
      "要素・関係のIDが不正または重複しています"
    );
    ids.add(item.id);
    provenance(item.data);
  }
  for (const node of graph.nodes) {
    validateNode(node);
  }
  const nodeKinds = new Map(graph.nodes.map((n) => [n.id, n.data.kind]));
  for (const node of graph.nodes) {
    validateDrillInto(node, nodeKinds);
  }
  const nodeIds = new Set(graph.nodes.map((n) => n.id));
  for (const edge of graph.edges) {
    need(
      nodeIds.has(edge.source) && nodeIds.has(edge.target),
      "接続先が見つかりません"
    );
    need(text(edge.label), "関係の条件ラベルが必要です");
  }
  orderedDiagrams(graph);
};

const validateComment = (comment) => {
  need(
    object(comment) &&
      id(comment.id) &&
      text(comment.text) &&
      object(comment.target),
    "指摘の形式が不正です"
  );
  need(
    comment.target.view === "whole" ||
      ([...views, "verification"].includes(comment.target.view) &&
        id(comment.target.id)),
    "指摘対象が不正です"
  );
};

const validateRetired = (entry) => {
  if (entry?.view === "verification") {
    // Referential checks no longer apply to a removed record; keep it legible.
    need(
      Object.values(VERIFICATION_ENTITIES).includes(entry.entity) &&
        object(entry.item) &&
        id(entry.item.id) &&
        nonempty(entry.item.statement ?? entry.item.title),
      "削除記録が不正です"
    );
    evidence(entry.item.evidence);
    return;
  }
  need(
    object(entry) &&
      views.includes(entry.view) &&
      ["node", "edge"].includes(entry.entity) &&
      object(entry.item) &&
      id(entry.item.id),
    "削除記録が不正です"
  );
  provenance(entry.item.data);
  if (entry.entity === "node") {
    validateNode(entry.item);
  } else {
    need(
      id(entry.item.source) && id(entry.item.target),
      "削除した関係の端点が不正です"
    );
  }
  need(
    entry.entity === "node"
      ? nonempty(entry.item.data.label)
      : text(entry.item.label),
    "削除対象の名称が不正です"
  );
};

const validateTerm = (term) => {
  need(
    object(term) &&
      nonempty(term.term) &&
      text(term.definition) &&
      ["confirmed", "draft"].includes(term.status),
    "用語辞書の形式が不正です"
  );
  evidence(term.evidence);
};

const validateScenario = (scenario) => {
  need(
    object(scenario) &&
      id(scenario.id) &&
      nonempty(scenario.title) &&
      views.includes(scenario.model) &&
      ["confirmed", "draft"].includes(scenario.status),
    "シナリオの形式が不正です"
  );
  need(
    Array.isArray(scenario.given) &&
      scenario.given.length > 0 &&
      scenario.given.every(nonempty) &&
      nonempty(scenario.when) &&
      Array.isArray(scenario.then) &&
      scenario.then.length > 0 &&
      scenario.then.every(nonempty),
    "シナリオの前提・操作・結果が必要です"
  );
  evidence(scenario.evidence);
  need(
    scenario.status !== "confirmed" || scenario.evidence.length > 0,
    "根拠付きシナリオには根拠が必要です"
  );
};

const validateChange = (change) => {
  need(
    object(change) &&
      id(change.id) &&
      nonempty(change.title) &&
      text(change.reason) &&
      ["proposed", "agreed"].includes(change.status),
    "実装変更候補の形式が不正です"
  );
  evidence(change.evidence);
};

// A rule may point at a removed element: deleting a proposed node must not
// invalidate the rule, and the retired record keeps the target attributable.
const elementIds = (doc, view) =>
  new Set([
    ...[...doc.models[view].nodes, ...doc.models[view].edges].map((i) => i.id),
    ...doc.retired.filter((r) => r.view === view).map((r) => r.item.id),
  ]);
const validateRule = (rule, doc) => {
  need(
    object(rule) &&
      oneOf(RULE_KINDS, rule.kind) &&
      nonempty(rule.statement) &&
      views.includes(rule.model),
    "業務ルールの形式が不正です"
  );
  provenance(rule);
  const known = elementIds(doc, rule.model);
  need(
    Array.isArray(rule.targets) &&
      rule.targets.length > 0 &&
      rule.targets.every((target) => known.has(target)),
    "業務ルールの関連先が見つかりません"
  );
};
const validateBoundary = (boundary) => {
  need(
    object(boundary) && oneOf(BOUNDARIES, boundary.kind),
    "検証の境界が不正です"
  );
  provenance(boundary);
};
const validateResult = (result) => {
  need(
    object(result) && oneOf(RESULTS, result.status),
    "検証結果の区分が不正です"
  );
  // Only an actual run is a result; reading a test or not running it is not.
  need(
    ["READ", "NOT_RUN"].includes(result.status) ||
      (nonempty(result.command) &&
        commitId(result.revision) &&
        nonempty(result.source)),
    "実行結果には実行コマンド・対象revision・出所が必要です"
  );
  const replay = ["seed", "counterexample"].filter(
    (key) => result[key] !== undefined
  );
  need(
    replay.every((key) => nonempty(result[key])),
    "seed・反例は空でない文字列で指定してください"
  );
  need(
    replay.length === 0 || !["READ", "NOT_RUN"].includes(result.status),
    "seed・反例は実際の実行結果にだけ記録できます"
  );
  need(
    result.scope === undefined || nonempty(result.scope),
    "探索した範囲は空でない文字列で指定してください"
  );
  need(
    result.scope === undefined || !["READ", "NOT_RUN"].includes(result.status),
    "探索した範囲は実際の実行結果にだけ記録できます"
  );
};
const validateExistingTest = (item, rules, version) => {
  need(
    object(item) && nonempty(item.title) && Array.isArray(item.evidence),
    "既存テストの形式が不正です"
  );
  evidence(item.evidence);
  need(item.evidence.length > 0, "既存テストの形式が不正です（読んだ位置の根拠が必要です）");
  need(
    Array.isArray(item.rules) &&
      (version >= 5 || item.rules.length > 0) &&
      item.rules.every((ruleId) => rules.has(ruleId)),
    "既存テストが守る業務ルールが見つかりません（業務ルールのない既存テストにはschemaVersion: 5が必要です）"
  );
  need(
    item.rules.every((ruleId) => rules.get(ruleId).model === "current"),
    "改善案の業務ルールには既存テストを紐づけられません"
  );
  validateBoundary(item.boundary);
  validateResult(item.result);
  validateMethod(item.method);
  need(
    item.method !== "PROPERTY" ||
      item.result.status !== "FAILED" ||
      item.result.counterexample !== undefined,
    "失敗したプロパティベーステストには縮小された反例が必要です"
  );
  // Only an explicit formal-model method tightens MODEL_*; older documents stay valid.
  need(
    !["QUINT", "ALLOY"].includes(item.method) ||
      item.result.status !== "MODEL_COUNTEREXAMPLE" ||
      item.result.counterexample !== undefined,
    "形式モデルで反例ありの結果には反例が必要です"
  );
  need(
    item.method !== "ALLOY" ||
      item.result.status !== "MODEL_NO_COUNTEREXAMPLE" ||
      item.result.scope !== undefined,
    "Alloyで反例なしの結果には実際に探索した範囲が必要です"
  );
};
// Unknown methods are rejected so a newer method never round-trips undisplayed.
const validateMethod = (method) =>
  need(
    method === undefined || oneOf(METHODS, method),
    "検証手法が不正です"
  );
const nonemptyLines = (v) => Array.isArray(v) && v.length > 0 && v.every(nonempty);
const validateProperty = (item) => {
  need(
    item.method === "PROPERTY" || item.property === undefined,
    "性質にはmethod: PROPERTYが必要です"
  );
  if (
    item.method !== "PROPERTY" ||
    (item.decision === "DECLINE" && item.property === undefined)
  ) {
    return;
  }
  const p = item.property;
  need(
    object(p) &&
      nonempty(p.statement) &&
      nonemptyLines(p.preconditions) &&
      nonemptyLines(p.inputs) &&
      nonempty(p.observation),
    "性質には成り立つ性質・事前条件・生成範囲・観測する結果が必要です"
  );
  provenance(p);
};
// A hold cannot be settled yet and a decline only says why a method is unneeded,
// so neither names the error, boundary or tests a justified decision needs.
const unjustified = (item) => ["HOLD", "DECLINE"].includes(item.decision);
const PLAN_METHODS = ["MBT", "QUINT", "ALLOY", "MUTATION"];
const validatePlan = (item) => {
  need(
    PLAN_METHODS.includes(item.method) || item.plan === undefined,
    "計画にはMBT・QUINT・ALLOY・MUTATIONのいずれかの検証手法が必要です"
  );
  if (item.plan === undefined && item.decision === "DECLINE") {
    return;
  }
  if (!PLAN_METHODS.includes(item.method)) {
    return;
  }
  const p = item.plan;
  need(
    object(p) &&
      nonempty(p.target) &&
      nonempty(p.expectedEvidence) &&
      nonempty(p.limits),
    "計画には対象・確かめたことになる観測・保証しないことが必要です"
  );
  provenance(p);
  need(
    item.method !== "MBT" || (nonempty(p.mapping) && nonempty(p.coverage)),
    "モデルベーステストの計画には対応と被覆目標が必要です"
  );
  need(
    item.method !== "ALLOY" || nonempty(p.scope),
    "Alloyの計画には探索上限と制約が必要です"
  );
  // Optional fields are displayed, so a present one must be readable text.
  need(
    ["mapping", "coverage", "scope"].every(
      (key) => p[key] === undefined || nonempty(p[key])
    ),
    "計画の項目は空でない文字列で指定してください"
  );
  need(
    item.method !== "MUTATION" ||
      unjustified(item) ||
      (item.tests ?? []).length > 0,
    "ミューテーションテストの候補には検出を確かめる既存テストが必要です"
  );
};
// Only a v5 DELETE of tests that keep no rule may omit the rule.
const isolatedDelete = (item, tests, version) =>
  version >= 5 &&
  item.decision === "DELETE" &&
  item.rule === undefined &&
  (item.tests ?? []).length > 0 &&
  item.tests.every((testId) => tests.get(testId)?.rules.length === 0);
const validateCandidate = (item, rules, tests, version) => {
  need(
    object(item) &&
      nonempty(item.title) &&
      oneOf(DECISIONS, item.decision) &&
      (item.tests === undefined || Array.isArray(item.tests)),
    "検証候補の形式が不正です"
  );
  evidence(item.evidence);
  validateMethod(item.method);
  validateProperty(item);
  validatePlan(item);
  need(
    item.decision !== "DECLINE" ||
      (item.method !== undefined && item.rule !== undefined && nonempty(item.reason)),
    "不採用の検証候補には検証手法・業務ルール・理由が必要です"
  );
  need(
    unjustified(item) ||
      (nonempty(item.error) &&
        (item.rule !== undefined || isolatedDelete(item, tests, version)) &&
        item.boundary !== undefined &&
        nonempty(item.reason)),
    "保留以外の検証候補には検出したい誤り・守る業務ルール・検証の境界・理由が必要です"
  );
  need(
    unjustified(item) || item.evidence.length > 0,
    "保留以外の検証候補には理由の根拠が必要です"
  );
  need(
    item.rule === undefined || rules.has(item.rule),
    "検証候補の業務ルールが見つかりません"
  );
  if (item.boundary !== undefined) {
    validateBoundary(item.boundary);
  }
  const targets = item.tests ?? [];
  need(
    !["KEEP", "MERGE", "DELETE"].includes(item.decision) || targets.length > 0,
    "維持・統合・削除の候補には対象の既存テストが必要です"
  );
  need(
    targets.every((testId) => tests.has(testId)),
    "対象の既存テストが見つかりません"
  );
  need(
    item.rule === undefined ||
      targets.every((testId) => tests.get(testId).rules.includes(item.rule)),
    "対象の既存テストが守る業務ルールと一致しません"
  );
};
const validateStory = (story, rules) => {
  need(
    object(story) &&
      nonempty(story.title) &&
      nonempty(story.actor) &&
      nonempty(story.want) &&
      nonempty(story.benefit) &&
      views.includes(story.model),
    "ユーザーストーリーの形式が不正です"
  );
  provenance(story);
  need(
    Array.isArray(story.rules) &&
      story.rules.length > 0 &&
      story.rules.every((ruleId) => rules.has(ruleId)),
    "ユーザーストーリーの業務ルールが見つかりません"
  );
  need(
    story.rules.every((ruleId) => rules.get(ruleId).model === story.model),
    "ユーザーストーリーは同じmodelの業務ルールだけを指せます"
  );
};
const validateScenarioRules = (scenario, rules) => {
  const refs = scenario.rules ?? [];
  need(
    Array.isArray(refs) && refs.every((ruleId) => rules.has(ruleId)),
    "代表例の業務ルールが見つかりません"
  );
  need(
    scenario.model === "proposed" ||
      refs.every((ruleId) => rules.get(ruleId).model === "current"),
    "現状の代表例は改善案の業務ルールを参照できません"
  );
};
const validateVerification = (doc) => {
  if (doc.schemaVersion === 2) {
    need(
      VERIFICATION_KEYS.every((key) => doc[key] === undefined),
      "業務ルール・既存テスト・検証候補にはschemaVersion: 3が必要です"
    );
    return;
  }
  const version = doc.schemaVersion;
  for (const key of version >= 5 ? VERIFICATION_KEYS : V5_ARRAYS) {
    need(Array.isArray(doc[key]), `${key}は配列で指定してください`);
  }
  const ids = VERIFICATION_KEYS.flatMap((key) => doc[key] ?? []).map(
    (i) => i?.id
  );
  need(
    ids.every(id) && new Set(ids).size === ids.length,
    "業務ルール・既存テスト・検証候補のIDが不正または重複しています"
  );
  for (const rule of doc.rules) {
    validateRule(rule, doc);
  }
  const rules = new Map(doc.rules.map((rule) => [rule.id, rule]));
  for (const item of doc.existingTests) {
    validateExistingTest(item, rules, version);
  }
  const tests = new Map(doc.existingTests.map((item) => [item.id, item]));
  for (const item of doc.verificationCandidates) {
    validateCandidate(item, rules, tests, version);
  }
  for (const item of doc.scenarios) {
    validateScenarioRules(item, rules);
  }
  for (const item of doc.userStories ?? []) {
    validateStory(item, rules);
  }
};

const validateResolutions = (items = []) => {
  need(Array.isArray(items), "解決記録は配列で指定してください");
  for (const item of items) {
    need(
      object(item) && nonempty(item.question) && nonempty(item.reason),
      "解決記録には元の質問と解決理由が必要です"
    );
    evidence(item.evidence);
  }
};

const semanticFields = {
  edges: ["label", "source", "target"],
  nodes: ["label", "kind"],
};
const validateEditResolutions = (items = []) => {
  need(Array.isArray(items), "編集解決記録は配列で指定してください");
  for (const item of items) {
    need(
      object(item) &&
        id(item.id) &&
        ["node", "edge"].includes(item.entity) &&
        semanticFields[item.entity === "node" ? "nodes" : "edges"].includes(
          item.field
        ) &&
        text(item.before) &&
        text(item.after) &&
        nonempty(item.reason),
      "編集解決記録には対象・変更前後の値・理由が必要です"
    );
    evidence(item.evidence);
  }
};
const validateHistory = (history = []) => {
  need(
    Array.isArray(history) &&
      history.every(id) &&
      new Set(history).size === history.length,
    "版履歴は重複のないrevisionの配列で指定してください"
  );
};

// Fields added in schemaVersion 4; an older template would round-trip them undisplayed.
const asArray = (v) => (Array.isArray(v) ? v : []);
const hasV4Fields = (doc) =>
  asArray(doc.scenarios).some((s) => s?.rules !== undefined) ||
  asArray(doc.verificationCandidates).some(
    (c) =>
      c?.method !== undefined ||
      c?.property !== undefined ||
      c?.plan !== undefined
  ) ||
  asArray(doc.existingTests).some(
    (t) =>
      t?.method !== undefined ||
      t?.result?.seed !== undefined ||
      t?.result?.counterexample !== undefined ||
      t?.result?.scope !== undefined
  );
// Fields added in schemaVersion 5. Rule-less tests and deletes fail their own checks below.
const hasV5Fields = (doc) =>
  doc.userStories !== undefined;
export const validateDocument = (doc) => {
  need(
    object(doc) && [2, 3, 4, 5].includes(doc.schemaVersion),
    "未対応のモデル形式です（schemaVersion: 2・3・4・5のいずれかが必要）"
  );
  need(
    doc.schemaVersion >= 5 || !hasV5Fields(doc),
    "ユーザーストーリーにはschemaVersion: 5が必要です"
  );
  need(
    doc.schemaVersion >= 4 || !hasV4Fields(doc),
    "代表例の業務ルール・検証手法・性質・計画・seed・反例・探索した範囲にはschemaVersion: 4が必要です"
  );
  need(id(doc.sessionId) && id(doc.revision), "sessionId・revisionが不正です");
  need(nonempty(doc.title) && text(doc.scope), "タイトル・対象範囲が必要です");
  need(
    object(doc.repository) &&
      nonempty(doc.repository.name) &&
      commitId(doc.repository.revision),
    "リポジトリと完全なコミットIDの参照版が必要です"
  );
  need(
    doc.basedOn === null ||
      (object(doc.basedOn) &&
        id(doc.basedOn.revision) &&
        id(doc.basedOn.exportId)),
    "basedOnが不正です"
  );
  need(object(doc.models), "現状・改善案が必要です");
  need(
    doc.needsReview === undefined || typeof doc.needsReview === "boolean",
    "needsReviewは真偽値で指定してください"
  );
  for (const view of views) {
    validateGraph(doc.models[view], view);
  }
  for (const key of [
    "comments",
    "retired",
    "glossary",
    "scenarios",
    "changes",
    "unresolved",
  ]) {
    need(Array.isArray(doc[key]), `${key}は配列で指定してください`);
  }
  for (const item of doc.comments) {
    validateComment(item);
  }
  need(
    new Set(doc.comments.map((c) => c.id)).size === doc.comments.length,
    "指摘IDが重複しています"
  );
  for (const item of doc.retired) {
    validateRetired(item);
  }
  for (const item of doc.glossary) {
    validateTerm(item);
  }
  for (const item of doc.scenarios) {
    validateScenario(item);
  }
  for (const item of doc.changes) {
    validateChange(item);
  }
  need(doc.unresolved.every(nonempty), "未解決事項は文字列で指定してください");
  validateVerification(doc);
  validateResolutions(doc.resolutions);
  validateEditResolutions(doc.editResolutions);
  validateHistory(doc.revisionHistory);
  // Imported JSON never supplies executable React Flow props, styles, or HTML.
  return structuredClone(doc);
};

export const signature = (doc) => JSON.stringify(doc);
export const canonical = (value) =>
  JSON.stringify(value, (_key, item) =>
    object(item)
      ? Object.fromEntries(
          Object.entries(item).toSorted(([a], [b]) => a.localeCompare(b))
        )
      : item
  );
const preservesEvidence = (before, after) =>
  before.every((ref) =>
    after.some((candidate) => canonical(ref) === canonical(candidate))
  );
const fieldValue = (item, key, field) =>
  key === "nodes" ? item.data[field] : item[field];
const preservesSemantics = (incoming, item, next, original, key) =>
  semanticFields[key].every((field) => {
    const before = fieldValue(item, key, field);
    const after = fieldValue(next, key, field);
    return (
      before === after ||
      (original && fieldValue(original, key, field) === before) ||
      incoming.editResolutions?.some(
        (record) =>
          record.id === item.id &&
          record.entity === (key === "nodes" ? "node" : "edge") &&
          record.field === field &&
          record.before === before &&
          record.after === after
      )
    );
  });
const preservesItems = (incoming, previous, view, key, seed) =>
  previous.models[view][key].every((item) => {
    const next = incoming.models[view][key].find(
      (candidate) => candidate.id === item.id
    );
    const removed = incoming.retired.find(
      (entry) =>
        entry.view === view &&
        entry.item.id === item.id &&
        entry.entity === (key === "nodes" ? "node" : "edge")
    );
    if (!next) {
      return Boolean(removed && canonical(removed.item) === canonical(item));
    }
    if (!preservesEvidence(item.data.evidence, next.data.evidence)) {
      return false;
    }
    const original = seed.models[view][key].find(
      (candidate) => candidate.id === item.id
    );
    if (
      view === "proposed" &&
      !preservesSemantics(incoming, item, next, original, key)
    ) {
      return false;
    }
    if (key !== "nodes") {
      return true;
    }
    // Preserve human layout and drillInto changes; AI may adjust either one
    // on nodes the human hasn't touched (drillInto is generation output,
    // not something a reviewer proposes, so it follows the layout rule).
    return [
      (n) => n.position,
      (n) => n.width,
      (n) => n.height,
      (n) => n.data.drillInto,
    ].every(
      (get) =>
        (original && canonical(get(original)) === canonical(get(item))) ||
        canonical(get(item)) === canonical(get(next))
    );
  });
// A retired verification ID may not come back as a different kind of record.
const reusesNoRetiredId = (incoming) =>
  incoming.retired
    .filter((entry) => entry.view === "verification")
    .every((entry) =>
      VERIFICATION_KEYS.every(
        (key) =>
          VERIFICATION_ENTITIES[key] === entry.entity ||
          !verificationOf(incoming)[key].some(
            (item) => item.id === entry.item.id
          )
      )
    );
const preservesReview = (incoming, saved) => {
  const previous = saved.document;
  let seed;
  try {
    seed = validateDocument(JSON.parse(saved.seed));
  } catch {
    return false;
  }
  return (
    incoming.schemaVersion >= previous.schemaVersion &&
    reusesNoRetiredId(incoming) &&
    incoming.repository.name === previous.repository.name &&
    incoming.repository.revision === previous.repository.revision &&
    previous.unresolved.every(
      (question) =>
        incoming.unresolved.includes(question) ||
        incoming.resolutions?.some((item) => item.question === question)
    ) &&
    ["resolutions", "editResolutions"].every((key) =>
      (previous[key] ?? []).every((item) =>
        incoming[key]?.some(
          (candidate) => canonical(item) === canonical(candidate)
        )
      )
    ) &&
    previous.comments.every((comment) =>
      incoming.comments.some(
        (candidate) => canonical(comment) === canonical(candidate)
      )
    ) &&
    previous.retired.every((entry) =>
      incoming.retired.some(
        (candidate) => canonical(entry) === canonical(candidate)
      )
    ) &&
    views.every((view) =>
      ["nodes", "edges"].every((key) =>
        preservesItems(incoming, previous, view, key, seed)
      )
    ) &&
    VERIFICATION_KEYS.every((key) =>
      verificationOf(previous)[key].every(
        (item) =>
          verificationOf(incoming)[key].some((next) => next.id === item.id) ||
          incoming.retired.some(
            (entry) =>
              entry.view === "verification" &&
              entry.entity === VERIFICATION_ENTITIES[key] &&
              canonical(entry.item) === canonical(item)
          )
      )
    )
  );
};
// History travels with copies/backups; a restore must not forget later revisions.
export const withRevisionHistory = (doc, ...previous) => ({
  ...doc,
  revisionHistory: [
    ...new Set(
      [doc, ...previous].flatMap((item) => [
        ...(item.revisionHistory ?? []),
        item.revision,
        item.basedOn?.revision,
      ])
    ),
  ].filter((revision) => revision && revision !== doc.revision),
});
export const reconcile = (incoming, saved) => {
  validateDocument(incoming);
  if (!saved) {
    return {
      conflict: false,
      document: withRevisionHistory(incoming),
      lastExport: null,
    };
  }
  validateDocument(saved.document);
  if (saved.document.sessionId !== incoming.sessionId) {
    throw new Error("別セッションの下書きです");
  }
  const sameSeed = saved.seed === signature(incoming);
  const acknowledged =
    incoming.basedOn &&
    incoming.revision !== saved.document.revision &&
    !withRevisionHistory(saved.document).revisionHistory.includes(
      incoming.revision
    ) &&
    incoming.basedOn.revision === saved.document.revision &&
    incoming.basedOn.exportId === saved.lastExport?.id &&
    saved.lastExport.signature === signature(saved.document);
  if (sameSeed) {
    return {
      conflict: false,
      document: saved.document,
      lastExport: saved.lastExport ?? null,
    };
  }
  if (acknowledged && preservesReview(incoming, saved)) {
    return {
      conflict: false,
      document: withRevisionHistory(incoming, saved.document),
      lastExport: null,
    };
  }
  return {
    conflict: true,
    document: saved.document,
    lastExport: saved.lastExport ?? null,
  };
};

export const editItem = (doc, view, entity, itemId, patch) => {
  need(
    views.includes(view) && ["node", "edge"].includes(entity),
    "編集対象が不正です"
  );
  const next = structuredClone(doc);
  const item = next.models[view][entity === "node" ? "nodes" : "edges"].find(
    (n) => n.id === itemId
  );
  need(item, "編集対象が見つかりません");
  const layoutKeys = new Set(["position", "width", "height"]);
  need(!Object.hasOwn(patch, "id"), "IDは変更できません");
  const semantic = Object.keys(patch).some((key) => !layoutKeys.has(key));
  need(
    view === "proposed" || !semantic,
    "現状の業務内容は指摘から再確認してください"
  );
  Object.assign(item, patch);
  if (semantic) {
    item.data = { ...item.data, origin: "proposal" };
    next.needsReview = true;
  }
  return validateDocument(next);
};

export const removeItem = (doc, entity, itemId) => {
  const next = structuredClone(doc);
  const graph = next.models.proposed;
  const nodes =
    entity === "node" ? graph.nodes.filter((n) => n.id === itemId) : [];
  const edges = graph.edges.filter(
    (e) =>
      e.id === itemId ||
      nodes.some((n) => n.id === e.source || n.id === e.target)
  );
  next.retired.push(
    ...nodes.map((item) => ({ entity: "node", item, view: "proposed" })),
    ...edges.map((item) => ({ entity: "edge", item, view: "proposed" }))
  );
  graph.nodes = graph.nodes.filter((n) => !nodes.includes(n));
  graph.edges = graph.edges.filter((e) => !edges.includes(e));
  // A survivor's drillInto may point into what was just removed (e.g. an
  // architecture node drilling into a deleted function-flow node).
  const removedIds = new Set(nodes.map((n) => n.id));
  for (const node of graph.nodes) {
    if (removedIds.has(node.data.drillInto)) {
      delete node.data.drillInto;
    }
  }
  next.needsReview = true;
  return validateDocument(next);
};

const md = (s) =>
  String(s)
    .replaceAll(/[\\`*_{}[\]()#+.!|>~<-]/gu, "\\$&")
    .replaceAll("\n", " ");
const mermaidText = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("\n", " ");
export const toMermaid = (graph) => {
  // Use generated diagram IDs: user-provided IDs like "end" have Mermaid meaning.
  const ids = new Map(graph.nodes.map((n, i) => [n.id, `N${i}`]));
  return [
    "flowchart LR",
    ...graph.nodes.map(
      (n) => `  ${ids.get(n.id)}["${mermaidText(n.data.label)}"]`
    ),
    ...graph.edges.map(
      (e) =>
        `  ${ids.get(e.source)} -->|"${mermaidText(e.label).replaceAll("|", "&#124;")}"| ${ids.get(e.target)}`
    ),
  ].join("\n");
};
const refs = (items) =>
  items
    .map(
      (r) =>
        `- ${md(r.path)}${r.line ? `:${r.line}` : ""} / ${md(r.symbol)} @ ${md(r.revision)}`
    )
    .join("\n");
const clean = (s) => String(s).replaceAll(/[\r\n]/gu, " ");
const codeSpan = (s) => {
  const value = clean(s);
  const fence = "`".repeat(
    Math.max(0, ...[...value.matchAll(/`+/gu)].map((m) => m[0].length)) + 1
  );
  return `${fence} ${value} ${fence}`;
};
export const retiredLabel = (item) =>
  item.data?.label ?? item.label ?? item.statement ?? item.title ?? item.id;
// Rule targets may name retired elements (see elementIds).
export const elementName = (doc, view, elementId) =>
  retiredLabel(
    [...doc.models[view].nodes, ...doc.models[view].edges].find(
      (i) => i.id === elementId
    ) ??
      doc.retired.find((r) => r.view === view && r.item.id === elementId).item
  );
const elementLabel = (doc, view, elementId) =>
  `${md(elementName(doc, view, elementId))}（${md(elementId)}）`;
export const boundaryText = (boundary) =>
  `${BOUNDARIES[boundary.kind]}（${ORIGINS[boundary.origin]}${boundary.origin === "code" ? "" : "・構造は未確認"}）`;
const resultText = (result) =>
  [
    `検証結果: ${RESULTS[result.status]}`,
    ...(result.command
      ? [
          `実行コマンド: ${codeSpan(result.command)}`,
          `対象版: ${md(result.revision)}`,
          `出所: ${md(result.source)}`,
        ]
      : []),
    ...(result.scope ? [`${RESULT_SCOPE_LABEL}: ${md(result.scope)}`] : []),
    ...(result.seed ? [`seed: ${codeSpan(result.seed)}`] : []),
    ...(result.counterexample
      ? [`反例: ${codeSpan(result.counterexample)}`]
      : []),
  ].join("\n");
export const EXAMPLES_AND_PROPERTIES_NOTE =
  "代表例は人と合意するための例で、性質はプロパティベーステストで確かめる業務ルールの言い換えです。どちらも実行や合格を意味せず、業務上の合意がない性質は未合意として示します。";
export const SCENARIO_STATUS = { confirmed: "根拠付き", draft: "草案" };
export const methodLines = (item) =>
  item.method ? [`検証手法: ${METHODS[item.method]}`] : [];
// Only a business agreement makes a property agreed; a property read from code is not.
const propertyAgreement = (p) =>
  p.origin === "agreement" ? "合意済みの性質" : "未合意の性質";
export const propertyLines = (p, escape = String) => [
  `${propertyAgreement(p)}（${ORIGINS[p.origin]}）: ${escape(p.statement)}`,
  `事前条件: ${p.preconditions.map(escape).join("、")}`,
  `生成範囲: ${p.inputs.map(escape).join("、")}`,
  `観測する結果: ${escape(p.observation)}`,
];
// What a run actually explored, kept apart from the scope a plan intends.
export const RESULT_SCOPE_LABEL = "実際に探索した範囲";
export const LIMITS_LABEL = "保証しないこと";
export const planLines = (p, escape = String) => [
  `計画の対象（${ORIGINS[p.origin]}）: ${escape(p.target)}`,
  `確かめたことになる観測: ${escape(p.expectedEvidence)}`,
  ...(p.mapping ? [`モデルと実装の対応: ${escape(p.mapping)}`] : []),
  ...(p.coverage ? [`被覆目標: ${escape(p.coverage)}`] : []),
  ...(p.scope ? [`計画時の探索範囲: ${escape(p.scope)}`] : []),
];
export const methodLabel = (method) => (method ? METHODS[method] : "未定");
// Active candidates grouped by method in METHODS order (undecided last);
// declined methods are listed apart so they never read as a plan.
export const candidateGroups = (candidates) => ({
  declined: candidates.filter((c) => c.decision === "DECLINE"),
  groups: [...Object.keys(METHODS), undefined]
    .map((method) => [
      method,
      candidates.filter((c) => c.decision !== "DECLINE" && c.method === method),
    ])
    .filter(([, items]) => items.length > 0),
});
// Derived, never stored: the verification relation diagram shared by the HTML and
// verification.md. Layout is column per lane; every node carries its record id as itemId.
const LANES = ["story", "rule", "work", "unclassified"];
const LANE_PREFIX = {
  candidate: "検証候補",
  rule: "業務ルール",
  story: "ユーザーストーリー",
  test: "既存テスト",
};
export const verificationGraph = (doc) => {
  const { existingTests, rules, userStories, verificationCandidates } =
    verificationOf(doc);
  const findings = testFindings(existingTests);
  const notes = new Map();
  for (const t of findings.isolated) {
    notes.set(t.id, "孤立の疑い");
  }
  for (const d of findings.duplicates) {
    for (const t of d.tests) {
      notes.set(t.id, "重複の疑い");
    }
  }
  const storied = new Set(userStories.flatMap((s) => s.rules));
  const items = [
    ...userStories.map((s) => ["story", "story", s.id, s.title]),
    ...rules.map((r) => [
      "rule",
      storied.has(r.id) ? "rule" : "unclassified",
      r.id,
      r.statement,
    ]),
    ...existingTests.map((t) => ["test", "work", t.id, t.title]),
    ...verificationCandidates.map((c) => [
      "candidate",
      c.decision === "DECLINE" || !c.rule ? "unclassified" : "work",
      c.id,
      c.title,
    ]),
  ];
  const rows = new Map(LANES.map((lane) => [lane, 0]));
  const nodes = items.map(([kind, lane, itemId, title]) => {
    const row = rows.get(lane);
    rows.set(lane, row + 1);
    const note = notes.get(itemId);
    return {
      id: `${kind}:${itemId}`,
      itemId,
      kind,
      label: `${LANE_PREFIX[kind]}: ${title}${note ? `（${note}）` : ""}`,
      lane,
      note,
      title,
      x: LANES.indexOf(lane) * 320,
      y: row * 110,
    };
  });
  const edge = (source, target) => ({
    id: `${source}->${target}`,
    source,
    target,
  });
  return {
    edges: [
      ...userStories.flatMap((s) =>
        s.rules.map((r) => edge(`story:${s.id}`, `rule:${r}`))
      ),
      ...existingTests.flatMap((t) =>
        t.rules.map((r) => edge(`rule:${r}`, `test:${t.id}`))
      ),
      ...verificationCandidates.flatMap((c) => [
        ...(c.rule ? [edge(`rule:${c.rule}`, `candidate:${c.id}`)] : []),
        ...(c.tests ?? []).map((t) =>
          edge(`candidate:${c.id}`, `test:${t}`)
        ),
      ]),
    ],
    nodes,
  };
};
// Derived, never stored: the decision card of one verification candidate, shared by the HTML
// and verification.md. Only DELETE and MERGE lose protection: rules of the target tests that no
// other existing test keeps, and the stories that need them.
export const decisionCard = (doc, candidateId) => {
  const { existingTests, rules, userStories, verificationCandidates } =
    verificationOf(doc);
  const c = verificationCandidates.find((item) => item.id === candidateId);
  if (!c) {
    return undefined;
  }
  const losing = ["DELETE", "MERGE"].includes(c.decision);
  const targets = new Set(c.tests ?? []);
  const targetRules = existingTests
    .filter((t) => targets.has(t.id))
    .flatMap((t) => t.rules);
  const kept = new Set(
    existingTests.filter((t) => !targets.has(t.id)).flatMap((t) => t.rules)
  );
  const lostIds = new Set(
    losing ? targetRules.filter((r) => !kept.has(r)) : []
  );
  const lost = losing
    ? {
        rules: rules.filter((r) => lostIds.has(r.id)),
        stories: userStories.filter((s) => s.rules.some((r) => lostIds.has(r))),
      }
    : undefined;
  const names = (items, label) => items.map((i) => i[label]).join("、");
  const lostText = !lost
    ? "変化なし"
    : lost.rules.length > 0
      ? `業務ルール: ${names(lost.rules, "statement")}${lost.stories.length ? ` / ユーザーストーリー: ${names(lost.stories, "title")}` : ""}`
      : targetRules.length === 0
        ? "なし（どのルールも守っていない既存テストです）"
        : "なし（他の既存テストが同じルールを守っています）";
  return {
    decision: DECISIONS[c.decision],
    error: c.error || "未記入",
    limits: c.plan ? c.plan.limits : "保証範囲は未記入",
    lost,
    lostText,
    title: c.title,
  };
};
export const cardLines = (card, escape = String) => [
  `検出したい誤り: ${escape(card.error)}`,
  `${LIMITS_LABEL}: ${escape(card.limits)}`,
  `守られなくなる範囲: ${escape(card.lostText)}`,
  `判断: ${card.decision}`,
];
const verificationMermaid = (graph) => {
  const ids = new Map(graph.nodes.map((n, i) => [n.id, `V${i}`]));
  const line = (n) => `${ids.get(n.id)}["${mermaidText(n.label)}"]`;
  const inLane = (lane) => graph.nodes.filter((n) => n.lane === lane);
  const unclassified = inLane("unclassified");
  return [
    "flowchart LR",
    ...graph.nodes.filter((n) => n.lane !== "unclassified").map((n) => `  ${line(n)}`),
    ...(unclassified.length
      ? [
          '  subgraph U["未分類"]',
          ...unclassified.map((n) => `    ${line(n)}`),
          "  end",
        ]
      : []),
    ...graph.edges.map((e) => `  ${ids.get(e.source)} --> ${ids.get(e.target)}`),
  ].join("\n");
};
const TIA_NOTE =
  "TIA（変更時に先に実行するテストの選択）の選外は、統合・削除の理由になりません。";
const verificationMarkdown = (doc) => {
  const { existingTests, rules, userStories, verificationCandidates } =
    verificationOf(doc);
  const testById = new Map(existingTests.map((t) => [t.id, t]));
  const storySection = (s) =>
    [
      `\n## ユーザーストーリー: ${md(s.title)}`,
      `ID: ${md(s.id)} / ${VIEW_LABELS[s.model]} / ${ORIGINS[s.origin]}`,
      `${md(s.actor)}が、${md(s.want)}。理由: ${md(s.benefit)}`,
      `守る業務ルール: ${s.rules.map((r) => md(r)).join("、")}`,
      refs(s.evidence),
    ].join("\n");
  const testSection = (t) =>
    [
      `\n### 既存テスト: ${md(t.title)}`,
      `ID: ${md(t.id)}`,
      ...methodLines(t),
      `検証の境界: ${boundaryText(t.boundary)}`,
      resultText(t.result),
      refs(t.evidence),
    ].join("\n");
  const candidateSection = (c) =>
    [
      `\n#### 検証候補: ${md(c.title)}`,
      `ID: ${md(c.id)} / 判断: ${DECISIONS[c.decision]}`,
      ...methodLines(c),
      ...(c.property
        ? [
            ...propertyLines(c.property, md),
            ...(c.property.evidence.length
              ? ["性質の根拠:", refs(c.property.evidence)]
              : []),
          ]
        : []),
      ...(c.plan
        ? [
            ...planLines(c.plan, md),
            `**${LIMITS_LABEL}**: ${md(c.plan.limits)}`,
            ...(c.plan.evidence.length
              ? ["計画の根拠:", refs(c.plan.evidence)]
              : []),
          ]
        : []),
      ...(c.error ? [`検出したい誤り: ${md(c.error)}`] : []),
      ...(c.boundary ? [`検証の境界: ${boundaryText(c.boundary)}`] : []),
      ...(c.reason ? [`理由: ${md(c.reason)}`] : []),
      ...(c.tests ?? []).map(
        (testId) =>
          `対象の既存テスト: ${md(testById.get(testId).title)}（${md(testId)}）`
      ),
      "判断カード:",
      ...cardLines(decisionCard(doc, c.id), md).map((line) => `- ${line}`),
      refs(c.evidence),
    ].join("\n");
  const candidateBlock = (items) => {
    const { declined, groups } = candidateGroups(items);
    return [
      ...groups.flatMap(([method, group]) => [
        `\n### 検証手法: ${methodLabel(method)}`,
        ...group.map(candidateSection),
      ]),
      ...(declined.length
        ? ["\n### 不採用の検証手法", ...declined.map(candidateSection)]
        : []),
    ];
  };
  const unassigned = verificationCandidates.filter((c) => !c.rule);
  const findings = testFindings(existingTests);
  const diagram = verificationGraph(doc);
  return [
    "# 検証方針",
    "根拠と検証結果は別の区分です。根拠はコードで確認・業務上の合意・AIの推測・未検証の改善案を、検証結果はテストや形式モデルを実際にどう扱ったかを示します。テストを読んだことは、実行や合格を意味しません。" + EXAMPLES_AND_PROPERTIES_NOTE,
    ...(verificationCandidates.some((c) => ["MERGE", "DELETE"].includes(c.decision))
      ? [TIA_NOTE]
      : []),
    ...(diagram.nodes.length
      ? ["\n## 検証の関係図", "```mermaid", verificationMermaid(diagram), "```"]
      : []),
    ...userStories.map(storySection),
    ...(rules.length ? [] : ["\n業務ルールは未登録です。"]),
    ...rules.flatMap((r) => [
      `\n## 業務ルール: ${md(r.statement)}`,
      `ID: ${md(r.id)} / ${RULE_KINDS[r.kind]} / ${VIEW_LABELS[r.model]} / ${ORIGINS[r.origin]}`,
      `関連要素: ${r.targets.map((t) => elementLabel(doc, r.model, t)).join("、")}`,
      refs(r.evidence),
      ...doc.scenarios
        .filter((s) => s.rules?.includes(r.id))
        .map(
          (s) =>
            `代表例: ${md(s.title)}（${VIEW_LABELS[s.model]} / ${SCENARIO_STATUS[s.status]}）`
        ),
      ...existingTests.filter((t) => t.rules.includes(r.id)).map(testSection),
      ...candidateBlock(verificationCandidates.filter((c) => c.rule === r.id)),
    ]),
    ...(unassigned.length
      ? ["\n## 業務ルールが未定の検証候補", ...candidateBlock(unassigned)]
      : []),
    ...(findings.isolated.length || findings.duplicates.length
      ? [
          "\n## 孤立と重複の疑い",
          "導出した注記です。孤立や重複の疑いだけでは、統合や削除の根拠になりません。",
          ...findings.isolated.flatMap((t) => [
            `- 孤立した既存テスト: ${md(t.title)}（${md(t.id)}）`,
            testSection(t),
          ]),
          ...findings.duplicates.map(
            (d) =>
              `- 重複の疑い: ${d.tests.map((t) => `${md(t.title)}（${md(t.id)}）`).join("、")}（業務ルール: ${md(d.rule)} / ${BOUNDARIES[d.boundary]} / ${METHODS[d.method]}）`
          ),
        ]
      : []),
    "\n## 未確認事項",
    ...verificationCandidates
      .filter((c) => c.decision === "HOLD")
      .map((c) => `- 保留: ${md(c.title)}`),
    ...verificationCandidates
      .filter((c) => c.property && c.property.origin !== "agreement")
      .map(
        (c) =>
          `- 未合意の性質: ${md(c.title)}（${ORIGINS[c.property.origin]}）`
      ),
    ...existingTests
      .filter((t) => ["READ", "NOT_RUN"].includes(t.result.status))
      .map(
        (t) => `- 実行結果なし: ${md(t.title)}（${RESULTS[t.result.status]}）`
      ),
    ...[...existingTests, ...verificationCandidates]
      .filter((item) => item.boundary && item.boundary.origin !== "code")
      .map(
        (item) =>
          `- 境界の構造が未確認: ${md(item.title)}（${BOUNDARIES[item.boundary.kind]}）`
      ),
  ].join("\n");
};
// A node's kind alone names its layer (see model.md).
const LAYER_ORDER = ["business", "architecture", "function-flow"];
const LAYER_LABELS = {
  architecture: "アーキテクチャ層",
  business: "業務フロー層",
  "function-flow": "関数フロー層",
};
const layerOf = (kind) => {
  if (ARCHITECTURE_KINDS.includes(kind)) {
    return "architecture";
  }
  if (FLOW_KINDS.includes(kind)) {
    return "function-flow";
  }
  return "business";
};
const byLayer = (graph) => {
  const layers = new Map(LAYER_ORDER.map((l) => [l, { edges: [], nodes: [] }]));
  const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));
  const nodeLayer = new Map();
  for (const node of graph.nodes) {
    const layer = layerOf(node.data.kind);
    nodeLayer.set(node.id, layer);
    layers.get(layer).nodes.push(node);
  }
  // Nothing forbids a schema-valid edge from spanning two layers; keep it
  // visible under its own heading rather than silently dropping it.
  const crossNodeIds = new Set();
  const crossEdges = [];
  for (const edge of graph.edges) {
    const layer = nodeLayer.get(edge.source);
    if (layer && layer === nodeLayer.get(edge.target)) {
      layers.get(layer).edges.push(edge);
    } else {
      crossEdges.push(edge);
      crossNodeIds.add(edge.source);
      crossNodeIds.add(edge.target);
    }
  }
  const cross = {
    edges: crossEdges,
    nodes: [...crossNodeIds]
      .map((nodeId) => nodeById.get(nodeId))
      .filter(Boolean),
  };
  return { cross, layers };
};
// Compare the recorded architecture only. Layout and evidence are not topology.
const architectureChange = (entity, before, after) => {
  if (!before) return "追加";
  if (!after) return "除去";
  if (entity === "edge") {
    if (before.source !== after.source || before.target !== after.target) {
      return "付け替え";
    }
    return before.label !== after.label ? "属性変更" : null;
  }
  return ["kind", "label", "drillInto"].some(
    (key) => before.data[key] !== after.data[key]
  ) ? "属性変更" : null;
};

export const architectureDelta = (models) => {
  const before = byLayer(models.current).layers.get("architecture");
  const after = byLayer(models.proposed).layers.get("architecture");
  // An omitted layer carries no evidence of removal.
  if (!before.nodes.length || !after.nodes.length) return null;
  const rows = [];
  for (const [entity, key] of [["node", "nodes"], ["edge", "edges"]]) {
    const current = new Map(before[key].map((item) => [item.id, item]));
    const proposed = new Map(after[key].map((item) => [item.id, item]));
    for (const id of new Set([...current.keys(), ...proposed.keys()])) {
      const a = current.get(id);
      const b = proposed.get(id);
      const change = architectureChange(entity, a, b);
      if (change) rows.push({ change, current: a, entity, id, proposed: b });
    }
  }
  return rows;
};

export const artifacts = (doc) => {
  const model = [
    `# ${md(doc.title)}`,
    `${md(doc.repository.name)} @ ${md(doc.repository.revision)}`,
    md(doc.scope),
  ];
  for (const view of views) {
    model.push(`\n## ${VIEW_LABELS[view]}`);
    const { cross, layers } = byLayer(doc.models[view]);
    for (const layer of LAYER_ORDER) {
      const graph = layers.get(layer);
      if (graph.nodes.length === 0) {
        continue;
      }
      model.push(
        `\n### ${LAYER_LABELS[layer]}`,
        "```mermaid",
        toMermaid(graph),
        "```"
      );
    }
    if (cross.edges.length > 0) {
      model.push("\n### 層をまたぐ関係", "```mermaid", toMermaid(cross), "```");
    }
    for (const item of [...doc.models[view].nodes, ...doc.models[view].edges]) {
      model.push(
        `\n### ${md(item.id)}: ${md(item.data.label ?? item.label)}`,
        ...(item.data.kind
          ? [
              `種別: ${item.data.kind}${item.data.drillInto ? ` / drillInto: ${item.data.drillInto}` : ""}`,
            ]
          : []),
        ORIGINS[item.data.origin],
        refs(item.data.evidence)
      );
    }
  }
  const { rules } = verificationOf(doc);
  model.push(
    "\n## 業務ルールと図の要素",
    ...rules.map(
      (r) =>
        `- ${md(r.id)}（${VIEW_LABELS[r.model]} / ${RULE_KINDS[r.kind]}）: ${md(r.statement)} → ${r.targets.map((t) => elementLabel(doc, r.model, t)).join("、")}`
    ),
    "\n## 指摘",
    ...doc.comments.map(
      (c) =>
        `- ${md(c.target.view)} / ${md(c.target.id ?? "全体")}: ${md(c.text)}`
    ),
    "\n## 削除記録",
    ...doc.retired.map(
      (r) =>
        `- ${md(r.view)} / ${md(r.item.id)}: ${md(retiredLabel(r.item))}`
    ),
    "\n## 未解決",
    ...doc.unresolved.map((s) => `- ${md(s)}`),
    "\n## 編集の解決記録",
    ...(doc.editResolutions ?? []).map(
      (item) =>
        `- proposed / ${md(item.entity)} / ${md(item.id)} / ${md(item.field)}: ${md(item.before)} → ${md(item.after)}\n${md(item.reason)}\n${refs(item.evidence)}`
    ),
    "\n## 解決記録",
    ...(doc.resolutions ?? []).map(
      (item) =>
        `\n### ${md(item.question)}\n${md(item.reason)}\n${refs(item.evidence)}`
    )
  );
  const glossary = [
    "# 用語辞書",
    ...doc.glossary.map(
      (t) =>
        `\n## ${md(t.term)}\n${t.status === "confirmed" ? "合意済み" : "草案"}\n\n${md(t.definition)}\n${refs(t.evidence)}`
    ),
  ].join("\n");
  const bdd = [
    `# レビュー用草案：テスト実行結果ではありません`,
    ...(doc.needsReview ? ["# モデル変更後の再確認待ち"] : []),
    `Feature: ${clean(doc.title)}`,
    ...doc.scenarios.map(
      (s) =>
        `\n  # ${s.model} / ${s.status}\n${[...s.evidence.map((r) => `  # ${clean(r.path)}:${r.line ?? ""} @ ${clean(r.revision)}`), ...(s.rules ?? []).map((ruleId) => `  # 業務ルール: ${clean(ruleId)}`)].join("\n")}\n  Scenario: ${clean(s.title)}\n${s.given.map((g, i) => `    ${i ? "And" : "Given"} ${clean(g)}`).join("\n")}\n    When ${clean(s.when)}\n${s.then.map((t, i) => `    ${i ? "And" : "Then"} ${clean(t)}`).join("\n")}`
    ),
  ].join("\n");
  const changes = [
    "# 実装変更候補",
    ...doc.changes.map(
      (c) =>
        `\n## ${md(c.title)}\n${c.status === "agreed" ? "合意済み・実装は別工程" : "提案・未実装"}\n\n${md(c.reason)}\n${refs(c.evidence)}`
    ),
  ].join("\n");
  const warning = doc.needsReview
    ? "> モデル変更後のためAIによる再確認が必要です。\n\n"
    : "";
  return {
    "changes.md": warning + changes,
    "glossary.md": warning + glossary,
    "model.md": model.join("\n"),
    "scenarios.feature": bdd,
    "verification.md": warning + verificationMarkdown(doc),
  };
};

export const feedback = (doc, exportId) => {
  const payload = {
    document: doc,
    exportId,
    format: "domain-studio-feedback-v1",
  };
  const json = JSON.stringify(payload, null, 2);
  const fence = "`".repeat(
    Math.max(3, ...[...json.matchAll(/`+/gu)].map((m) => m[0].length + 1))
  );
  return `# ドメインモデルのレビュー\nセッション: ${md(doc.sessionId)} / 版: ${md(doc.revision)}\n回答ID: ${exportId}\n\n指摘と改善案を再調査してください。現状はコードから再確認し、用語・BDD・変更候補・検証方針も整合させてください。更新版のbasedOnには、この版と回答IDを設定し、未解決事項と削除対象への指摘を保持してください。\n\n${doc.comments.map((c) => `- ${md(c.target.view)}/${md(c.target.id ?? "全体")}: ${md(c.text)}`).join("\n")}\n\n${fence}json\n${json}\n${fence}\n`;
};
