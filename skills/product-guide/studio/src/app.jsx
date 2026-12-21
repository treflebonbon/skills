import {
  ReactFlow,
  useReactFlow,
  useStore,
  Background,
  Controls,
  Handle,
  Position,
  NodeResizer,
  MarkerType,
} from "@xyflow/react";
import React, { memo, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";

import {
  KINDS,
  ARCHITECTURE_KINDS,
  FLOW_KINDS,
  ORIGINS,
  RULE_KINDS,
  RESULTS,
  DECISIONS,
  EXAMPLES_AND_PROPERTIES_NOTE,
  SCENARIO_STATUS,
  boundaryText,
  candidateGroups,
  LIMITS_LABEL,
  methodLabel,
  methodLines,
  planLines,
  propertyLines,
  RESULT_SCOPE_LABEL,
  architectureDelta,
  orderedDiagrams,
  elementName,
  rulesWithoutTests,
  retiredLabel,
  verificationGraph,
  decisionCard,
  cardLines,
  verificationOf,
  validateDocument,
  signature,
  reconcile,
  withRevisionHistory,
  editItem,
  removeItem,
  feedback,
  artifacts,
} from "./model.mjs";

import "@xyflow/react/dist/style.css";
import "./style.css";

const uid = () => crypto.randomUUID();
const names = { current: "現状", proposed: "改善案" };
const LAYERS = [
  { id: "architecture", kinds: ARCHITECTURE_KINDS, label: "アーキテクチャ" },
  { id: "flow", kinds: FLOW_KINDS, label: "関数フロー" },
  { id: "business", kinds: KINDS, label: "業務フロー" },
];
const LAYER_KINDS = Object.fromEntries(LAYERS.map((l) => [l.id, l.kinds]));
const layerOf = (kind) => LAYERS.find((l) => l.kinds.includes(kind)).id;
const NEW_NODE_DEFAULTS = {
  architecture: { kind: "MODULE", label: "新しいモジュール" },
  business: { kind: "PROCESS", label: "新しい業務" },
  flow: { kind: "STAGE", label: "新しいステージ" },
};
// Isolated so drillInto lookup doesn't add to App's own cyclomatic complexity.
const deriveLayerView = (graph, layer, selected) => {
  const layerKinds = LAYER_KINDS[layer];
  const layerNodes = graph.nodes.filter((n) =>
    layerKinds.includes(n.data.kind)
  );
  const layerNodeIds = new Set(layerNodes.map((n) => n.id));
  const layerEdges = graph.edges.filter(
    (e) => layerNodeIds.has(e.source) && layerNodeIds.has(e.target)
  );
  // An edge with exactly one endpoint in this layer is schema-valid
  // (model.md's cross-layer section) but would never satisfy layerEdges'
  // both-endpoints test in any single layer, so it must stay reachable for
  // review even though the canvas can't place its other endpoint here.
  const crossLayerEdges = graph.edges.filter(
    (e) => layerNodeIds.has(e.source) !== layerNodeIds.has(e.target)
  );
  const drillTarget =
    selected?.data?.drillInto &&
    graph.nodes.find((n) => n.id === selected.data.drillInto);
  return { crossLayerEdges, drillTarget, layerEdges, layerKinds, layerNodes };
};
const download = (name, content) => {
  const url = URL.createObjectURL(
    new Blob([content], { type: "text/plain;charset=utf-8" })
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
const DomainNode = memo(({ data, selected }) => (
  <div className={`domain-node kind-${data.kind}`}>
    <NodeResizer
      minWidth={100}
      minHeight={60}
      isVisible={selected}
      onResizeStart={data.startGesture}
      onResizeEnd={data.endGesture}
    />
    <Handle type="target" position={Position.Left} />
    <span className="node-kind">{data.kind}</span>
    <strong>{data.label}</strong>
    <span className="node-origin">{ORIGINS[data.origin]}</span>
    <Handle type="source" position={Position.Right} />
  </div>
));
const FitOnResize = () => {
  const { fitView } = useReactFlow();
  const width = useStore((state) => state.width);
  const height = useStore((state) => state.height);
  useEffect(() => {
    if (width && height) {
      void fitView();
    }
  }, [width, height, fitView]);
  return null;
};
const nodeTypes = { domain: DomainNode };
const load = (seed) => {
  let raw;
  try {
    raw = localStorage.getItem(`domain-studio:${seed.sessionId}`);
    const saved = raw ? JSON.parse(raw) : null;
    return { ...reconcile(seed, saved), error: "", raw, saved };
  } catch (error) {
    return {
      conflict: Boolean(raw),
      document: seed,
      error: `下書きを読み込めません。${error.message}`,
      lastExport: null,
      raw,
      saved: null,
    };
  }
};
const OriginBadge = ({ origin }) => (
  <span className={`origin-badge origin-${origin}`}>{ORIGINS[origin]}</span>
);
const Evidence = ({ evidence }) =>
  evidence.length ? (
    <details className="evidence-fold">
      <summary>根拠を見る（{evidence.length}件）</summary>
      <ul className="evidence">
        {evidence.map((ref, i) => (
          <li key={`${ref.path}-${i}`}>
            <code>
              {ref.path}
              {ref.line ? `:${ref.line}` : ""}
            </code>
            <span>{ref.symbol}</span>
            <small>参照版 {ref.revision}</small>
          </li>
        ))}
      </ul>
    </details>
  ) : (
    <p className="muted">コードの根拠は未登録です。</p>
  );
const CommentBox = ({
  doc,
  target,
  comment,
  setComment,
  draftTarget,
  commitDraft,
}) => (
  <>
    <h3>指摘・例外・訂正</h3>
    {doc.comments
      .filter((c) => c.target.view === target.view && c.target.id === target.id)
      .map((c) => (
        <p className="comment" key={c.id}>
          {c.text}
        </p>
      ))}
    <label>
      指摘を入力
      {comment && <small>入力先: {draftTarget.current?.id ?? "全体"}</small>}
      <textarea
        value={comment}
        onChange={(e) => {
          const { value } = e.target;
          // Clearing the draft (not just submitting it) must also drop the
          // captured target, or a fresh draft started after reselecting gets
          // silently attributed to whatever was selected when typing began.
          draftTarget.current = value ? (draftTarget.current ?? target) : null;
          setComment(value);
        }}
        rows={4}
        placeholder="認識の違い、例外条件、境界の疑問を記入"
      />
    </label>
    <button onClick={commitDraft}>指摘を追加</button>
  </>
);
const resultLines = (result) => [
  `検証結果: ${RESULTS[result.status]}`,
  ...(result.command
    ? [
        `実行コマンド: ${result.command}`,
        `対象版: ${result.revision}`,
        `出所: ${result.source}`,
      ]
    : []),
  ...(result.scope ? [`${RESULT_SCOPE_LABEL}: ${result.scope}`] : []),
  ...(result.seed ? [`seed: ${result.seed}`] : []),
  ...(result.counterexample ? [`反例: ${result.counterexample}`] : []),
];
const Record = ({ heading, lines, evidence, label, onComment, children }) => (
  <div className="record">
    <h4>{heading}</h4>
    {lines.map((line) => (
      <p key={line}>{line}</p>
    ))}
    <Evidence evidence={evidence} />
    {children}
    <button onClick={onComment}>{label}</button>
  </div>
);
const candidateLines = (c, testById) => [
  `判断: ${DECISIONS[c.decision]}`,
  ...methodLines(c),
  ...(c.property ? propertyLines(c.property) : []),
  ...(c.plan ? planLines(c.plan) : []),
  ...(c.error ? [`検出したい誤り: ${c.error}`] : []),
  ...(c.boundary ? [`検証の境界: ${boundaryText(c.boundary)}`] : []),
  ...(c.reason ? [`理由: ${c.reason}`] : []),
  ...(c.tests ?? []).map(
    (id) => `対象の既存テスト: ${testById.get(id)?.title ?? id}`
  ),
];
const LANE_HEADINGS = {
  rule: "業務ルール",
  story: "ユーザーストーリー",
  unclassified: "未分類",
  work: "既存テスト・検証候補",
};
const RelationNode = ({ data }) => (
  <div className={`relation-node ${data.kind}`}>
    <Handle type="target" position={Position.Left} isConnectable={false} />
    {data.heading ? (
      <strong className="lane-heading">{data.label}</strong>
    ) : (
      <button
        aria-pressed={data.active}
        className={data.active ? "active" : ""}
        onClick={data.onSelect}
      >
        {data.label}
      </button>
    )}
    <Handle type="source" position={Position.Right} isConnectable={false} />
  </div>
);
const relationNodeTypes = { relation: RelationNode };
// Read-only; selecting an element focuses its record id, like the list below.
const VerificationDiagram = ({ doc, focus, setFocus }) => {
  const graph = verificationGraph(doc);
  if (graph.nodes.length === 0) {
    return null;
  }
  const lanes = [...new Set(graph.nodes.map((n) => n.lane))];
  const heading = (lane) => ({
    data: { heading: true, kind: "heading", label: LANE_HEADINGS[lane] },
    draggable: false,
    id: `lane:${lane}`,
    position: {
      x: graph.nodes.find((n) => n.lane === lane).x,
      y: -50,
    },
    selectable: false,
    type: "relation",
  });
  return (
    <section aria-label="検証の関係図" className="relation-diagram">
      <h3>検証の関係図</h3>
      <ReactFlow
        edges={graph.edges.map((e) => ({
          ...e,
          markerEnd: { type: MarkerType.ArrowClosed },
          style: { stroke: "#203237", strokeWidth: 1.4 },
        }))}
        elementsSelectable={false}
        fitView
        maxZoom={1.5}
        minZoom={0.15}
        nodes={[
          ...lanes.map(heading),
          ...graph.nodes.map((n) => ({
            data: {
              active: focus === n.itemId,
              kind: n.note ? `${n.kind} flagged` : n.kind,
              label: n.label,
              onSelect: () => setFocus(n.itemId),
            },
            draggable: false,
            focusable: false,
            id: n.id,
            position: { x: n.x, y: n.y },
            type: "relation",
          })),
        ]}
        nodesConnectable={false}
        nodesDraggable={false}
        nodesFocusable={false}
        nodeTypes={relationNodeTypes}
        edgesFocusable={false}
      >
        <FitOnResize />
        <Background gap={24} color="#c7d2d0" />
        <Controls showInteractive={false} />
      </ReactFlow>
    </section>
  );
};
// Opens from a diagram element that is a verification candidate; answers go through the comment box.
const DecisionCard = ({ doc, focus, setFocus }) => {
  const card = focus && decisionCard(doc, focus);
  if (!card) {
    return null;
  }
  return (
    <section aria-label="判断カード" className="decision-card">
      <h3>判断カード: {card.title}</h3>
      {cardLines(card).map((line) => (
        <p key={line}>{line}</p>
      ))}
      <button onClick={() => setFocus(null)}>カードを閉じる</button>
    </section>
  );
};
const RuleGaps = ({ doc, setFocus }) => {
  const gaps = rulesWithoutTests(doc);
  if (!gaps.length) return null;
  const { nodes, edges } = doc.models.current;
  const live = new Set([...nodes, ...edges].map((item) => item.id));
  const openRule = (id) => {
    setFocus(id);
    const detail = document.getElementById(`rule-${id}`);
    detail.open = true;
    detail.querySelector("summary").focus();
  };
  return (
    <section aria-labelledby="gap-heading">
      <h2 id="gap-heading">既存テストの紐付けがない現行ルール（{gaps.length}件）</h2>
      <p className="muted">このモデルでの登録状況です。実際のテストの有無や合否は判定しません。</p>
      <table className="review-table" aria-labelledby="gap-heading">
        <thead>
          <tr><th>ルール</th><th>対象要素</th><th>検証候補</th></tr>
        </thead>
        <tbody>
          {gaps.map((rule) => {
            const candidates = doc.verificationCandidates.filter((c) => c.rule === rule.id);
            return (
              <tr key={rule.id}>
                <td data-label="ルール">
                  <button onClick={() => openRule(rule.id)}>{rule.statement}</button>
                  <small>{rule.id} · {ORIGINS[rule.origin]}</small>
                </td>
                <td data-label="対象要素">
                  {[...new Set(rule.targets)].map((id) => (
                    <div key={id}>
                      {elementName(doc, rule.model, id)}{!live.has(id) && "（削除済み）"}
                      <small>{id}</small>
                    </div>
                  ))}
                </td>
                <td data-label="検証候補">
                  {candidates.length === 0 && "未登録"}
                  {candidates.map((c) => (
                    <div key={c.id}>【{DECISIONS[c.decision]}】{c.title}</div>
                  ))}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
};
// Read-only: corrections arrive as comments and the agent regenerates records.
const VerificationPanel = ({ doc, focus, setFocus, children }) => {
  const { existingTests, rules, userStories, verificationCandidates } =
    verificationOf(doc);
  const testById = new Map(existingTests.map((t) => [t.id, t]));
  const isolatedTests = existingTests.filter((t) => t.rules.length === 0);
  const candidate = (c) => (
    <Record
      key={c.id}
      heading={`検証候補: ${c.title}`}
      lines={candidateLines(c, testById)}
      evidence={c.evidence}
      label="この検証候補に指摘"
      onComment={() => setFocus(c.id)}
    >
      {c.plan && (
        <>
          <p className="limits">
            <strong>{LIMITS_LABEL}</strong>: {c.plan.limits}
          </p>
          {c.plan.evidence.length > 0 && (
            <section aria-label="計画の根拠">
              <p>計画の根拠:</p>
              <Evidence evidence={c.plan.evidence} />
            </section>
          )}
        </>
      )}
      {c.property && (
        <section aria-label="性質の根拠">
          <p>性質の根拠:</p>
          <Evidence evidence={c.property.evidence} />
        </section>
      )}
    </Record>
  );
  const candidateBlock = (items) => {
    const { declined, groups } = candidateGroups(items);
    return (
      <>
        {groups.map(([method, group]) => {
          const label = `検証手法: ${methodLabel(method)}`;
          return (
            <section key={label} aria-label={label} className="method-group">
              <p className="method-label">
                {label}（{group.length}）
              </p>
              {group.map(candidate)}
            </section>
          );
        })}
        {declined.length > 0 && (
          <section aria-label="不採用の検証手法" className="method-group">
            <p className="method-label">不採用の検証手法（{declined.length}）</p>
            {declined.map(candidate)}
          </section>
        )}
      </>
    );
  };
  const unassigned = verificationCandidates.filter((c) => !c.rule);
  return (
    <div className="workspace">
      <section className="verification" aria-label="業務ルールと検証">
        <p>
          根拠（コードで確認・合意・推測・改善案）と検証結果（読んだのみ・未実行・実行結果・形式モデルの結果）は別の区分です。テストを読んだことは実行や合格を意味しません。
          {EXAMPLES_AND_PROPERTIES_NOTE}
        </p>
        <RuleGaps doc={doc} setFocus={setFocus} />
        <VerificationDiagram doc={doc} focus={focus} setFocus={setFocus} />
        <DecisionCard doc={doc} focus={focus} setFocus={setFocus} />
        {userStories.length > 0 && (
          <section aria-label="ユーザーストーリー">
            <h3>ユーザーストーリー（{userStories.length}）</h3>
            {userStories.map((story) => (
              <Record
                key={story.id}
                heading={`ユーザーストーリー: ${story.title}`}
                lines={[
                  `${story.actor}が、${story.want}。理由: ${story.benefit}`,
                  `${names[story.model]} · ${ORIGINS[story.origin]}`,
                  `守る業務ルール: ${story.rules
                    .map((id) => rules.find((r) => r.id === id)?.statement ?? id)
                    .join("、")}`,
                ]}
                evidence={story.evidence}
                label="このユーザーストーリーに指摘"
                onComment={() => setFocus(story.id)}
              />
            ))}
          </section>
        )}
        {rules.length === 0 && (
          <p className="muted">業務ルールは未登録です。</p>
        )}
        {rules.map((rule) => {
          const tests = existingTests.filter((t) => t.rules.includes(rule.id));
          const candidates = verificationCandidates.filter(
            (c) => c.rule === rule.id
          );
          const examples = doc.scenarios.filter((s) =>
            s.rules?.includes(rule.id)
          );
          const related = [rule, ...tests, ...candidates].some(
            (item) => item.id === focus
          );
          return (
            <details key={rule.id} id={`rule-${rule.id}`} data-rule={rule.id} open={related}>
              <summary>
                {RULE_KINDS[rule.kind]}: {rule.statement}
              </summary>
              <p className="provenance">
                {names[rule.model]} · <OriginBadge origin={rule.origin} />{" "}
                <small>{rule.id}</small>
              </p>
              <p>
                関連要素:{" "}
                {rule.targets
                  .map((id) => elementName(doc, rule.model, id))
                  .join("、")}
              </p>
              <Evidence evidence={rule.evidence} />
              <button onClick={() => setFocus(rule.id)}>
                この業務ルールに指摘
              </button>
              <h3>代表例（{examples.length}）</h3>
              <ul>
                {examples.map((s) => (
                  <li key={s.id}>
                    {s.title}（{names[s.model]} · {SCENARIO_STATUS[s.status]}）
                  </li>
                ))}
              </ul>
              <h3>既存テスト（{tests.length}）</h3>
              {tests.map((t) => (
                <Record
                  key={t.id}
                  heading={`既存テスト: ${t.title}`}
                  lines={[
                    ...methodLines(t),
                    `検証の境界: ${boundaryText(t.boundary)}`,
                    ...resultLines(t.result),
                  ]}
                  evidence={t.evidence}
                  label="この既存テストに指摘"
                  onComment={() => setFocus(t.id)}
                />
              ))}
              <h3>検証候補（{candidates.length}）</h3>
              {candidateBlock(candidates)}
            </details>
          );
        })}
        {isolatedTests.length > 0 && (
          <details open={isolatedTests.some((t) => t.id === focus)}>
            <summary>孤立の疑いのある既存テスト（{isolatedTests.length}）</summary>
            <p className="muted">
              どの業務ルールも守っていない既存テストです。孤立の疑いだけでは、統合や削除の根拠になりません。
            </p>
            {isolatedTests.map((t) => (
              <Record
                key={t.id}
                heading={`既存テスト: ${t.title}`}
                lines={[
                  ...methodLines(t),
                  `検証の境界: ${boundaryText(t.boundary)}`,
                  ...resultLines(t.result),
                ]}
                evidence={t.evidence}
                label="この既存テストに指摘"
                onComment={() => setFocus(t.id)}
              />
            ))}
          </details>
        )}
        {unassigned.length > 0 && (
          <details open>
            <summary>業務ルールが未定の検証候補（{unassigned.length}）</summary>
            {candidateBlock(unassigned)}
          </details>
        )}
      </section>
      <aside className="inspector" aria-label="検証への指摘">
        {children}
      </aside>
    </div>
  );
};
const BusinessDiagrams = ({ graph, onSelect }) => {
  const { process, sequence, stages } = orderedDiagrams(graph);
  const participants = [
    ...new Set(sequence.flatMap((e) => [e.source, e.target])),
  ];
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const select = (item, children) => (
    <button
      key={item.id}
      onClick={() =>
        onSelect({ entity: byId.has(item.id) ? "node" : "edge", id: item.id })
      }
    >
      {children}
      <small>{ORIGINS[item.data.origin]}</small>
    </button>
  );
  const relation = (edge) =>
    select(
      edge,
      <>
        <span className="direction" aria-hidden="true">
          →
        </span>
        {edge.label || "関係"}
      </>
    );
  return (
    <>
      {process.length > 0 && (
        <details className="delta business-diagram">
          <summary>工程図（{process.length}工程）</summary>
          <div className="process-steps">
            {process.map((n) => {
              const step = n.data.processStep;
              return select(
                n,
                <>
                  <strong>
                    {step.order}. {step.actor}
                  </strong>
                  <span>入力：{step.input}</span>
                  <b>{n.data.label}</b>
                  <span>出力：{step.output}</span>
                </>
              );
            })}
          </div>
        </details>
      )}
      {sequence.length > 0 && (
        <details className="delta business-diagram">
          <summary>シーケンス図（{sequence.length}件）</summary>
          <div
            className="sequence-scroll"
            role="region"
            aria-label="送受信の順序"
            tabIndex={0}
          >
            <div
              className="messages"
              style={{
                gridTemplateColumns: `repeat(${participants.length}, minmax(9rem, 1fr))`,
              }}
            >
              {participants.map((id, i) => {
                const n = byId.get(id);
                return (
                  <React.Fragment key={id}>
                    {select(n, n.data.label)}
                    <div
                      className="lifeline"
                      style={{
                        gridColumn: i + 1,
                        gridRow: `2 / span ${sequence.length}`,
                      }}
                    />
                  </React.Fragment>
                );
              })}
              {sequence.map((e) => {
                const from = participants.indexOf(e.source),
                  to = participants.indexOf(e.target);
                return (
                  <div
                    key={e.id}
                    className={from < to ? "message-right" : "message-left"}
                    style={{
                      "--inset": `${50 / (Math.abs(from - to) + 1)}%`,
                      gridColumn: `${Math.min(from, to) + 1} / span ${Math.abs(from - to) + 1}`,
                      gridRow: e.data.messageOrder + 1,
                    }}
                  >
                    {select(
                      e,
                      <>
                        <strong>
                          {e.data.messageOrder}. {e.label}
                        </strong>
                        <span>
                          {byId.get(e.source).data.label} →{" "}
                          {byId.get(e.target).data.label}
                        </span>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </details>
      )}
      {stages.length > 0 && (
        <details className="delta business-diagram">
          <summary>イベントモデリング（{stages.length}段階）</summary>
          {stages.map(({ stage, operations, eventCount, readCounts }) => (
            <section key={stage}>
              <h3>
                段階 {stage}
                {operations.length > 1
                  ? `（${operations.length}操作・${eventCount}イベント）`
                  : eventCount > 1 && `（${eventCount}イベント）`}
              </h3>
              {operations.map(({ command, branches }) => (
                <div
                  className="event-stage"
                  key={command.id}
                  role="group"
                  aria-label={command.data.label}
                >
                  {select(
                    command,
                    <>
                      <strong>操作</strong>
                      {command.data.label}
                    </>
                  )}
                  <div className="event-branches">
                    {branches.map(({ trigger, event, projections, shared }) => (
                      <div
                        className="event-branch"
                        key={event.id}
                        role="group"
                        aria-label={event.data.label}
                      >
                        {relation(trigger)}
                        {select(
                          event,
                          <>
                            <strong>イベント</strong>
                            {event.data.label}
                            {shared && <small>共有 · {event.id}</small>}
                          </>
                        )}
                        <div
                          className={
                            projections.length > 1 ? "event-branches" : undefined
                          }
                        >
                          {projections.map(({ edge, read }) => (
                            <div className="read-branch" key={edge.id}>
                              {relation(edge)}
                              {select(
                                read,
                                <>
                                  <strong>参照モデル</strong>
                                  {read.data.label}
                                  {readCounts.get(read.id) > 1 && (
                                    <small>共有 · {read.id}</small>
                                  )}
                                </>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </section>
          ))}
        </details>
      )}
    </>
  );
};
const ArchitectureDelta = ({ models, onSelect }) => {
  const rows = architectureDelta(models);
  if (!rows) {
    return (
      <p className="delta muted">
        構成差分を比較するには、現状と改善案の両方に構成要素が必要です。
      </p>
    );
  }
  if (!rows.length) return <p className="delta muted">構成差分（0件）</p>;
  const cell = (row, view) => {
    const item = row[view];
    if (!item) return "記載なし";
    const endpoint = (label, id) => (
      <span className="endpoint">
        <small>{label} · {id}</small>
        {models[view].nodes.find((n) => n.id === id).data.label}
      </span>
    );
    return (
      <button onClick={() => onSelect(view, { entity: row.entity, id: row.id })}>
        {row.entity === "node" ? (
          <>
            {item.data.label}
            <small>{item.data.kind}{item.data.drillInto && ` · 詳細 ${item.data.drillInto}`}</small>
          </>
        ) : (
          <>
            {endpoint("接続元", item.source)}
            {endpoint("接続先", item.target)}
            {item.label && <small>関係 · {item.label}</small>}
          </>
        )}
      </button>
    );
  };
  return (
    <details className="delta">
      <summary>構成差分（{rows.length}件）</summary>
      <p className="muted">
        調査範囲が同じか確認してください。追加・除去はモデル内の ID の差です。項目を選ぶと図で確認できます。
      </p>
      <table className="review-table" aria-label="構成差分">
        <thead>
          <tr><th>変更前</th><th>変更内容</th><th>変更案</th></tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={`${row.entity}:${row.id}`}>
              <td data-label="変更前">{cell(row, "current")}</td>
              <td data-label="変更内容">
                <strong>{row.change}</strong>
                <small>{row.entity === "node" ? "要素" : "関係"} · {row.id}</small>
              </td>
              <td data-label="変更案">{cell(row, "proposed")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
};
const Inspector = ({
  doc,
  graph,
  allNodes,
  crossLayerEdgeIds,
  kinds,
  selected,
  selection,
  setSelection,
  view,
  editable,
  edit,
  update,
  target,
  comment,
  setComment,
  draftTarget,
  commitDraft,
  drillTarget,
  onDrillInto,
  relatedRules,
  onOpenRule,
}) => (
  <aside className="inspector" aria-label="根拠と指摘">
    <label>
      レビュー対象
      <select
        aria-label="レビュー対象"
        value={selected ? `${selection.entity}:${selected.id}` : "whole"}
        onChange={(e) => {
          const [entity, id] = e.target.value.split(":");
          setSelection(id ? { entity, id } : null);
        }}
      >
        <option value="whole">全体フロー・境界</option>
        {graph.nodes.map((n) => (
          <option key={n.id} value={`node:${n.id}`}>
            {n.data.label}
          </option>
        ))}
        {graph.edges.map((e) => (
          <option key={e.id} value={`edge:${e.id}`}>
            関係: {e.label || e.id}
            {crossLayerEdgeIds?.has(e.id) ? "（他レイヤー）" : ""}
          </option>
        ))}
      </select>
    </label>
    <h2>
      {selected ? (selected.data.label ?? selected.label) : "全体フロー・境界"}
    </h2>
    {selected && (
      <div key={`${view}-${selected.id}`}>
        <p className="provenance">
          <OriginBadge origin={selected.data.origin} /> <small>{selected.id}</small>
        </p>
        <label>
          {selection.entity === "node" ? "名称" : "条件ラベル"}
          <input
            aria-label={selection.entity === "node" ? "名称" : "条件ラベル"}
            readOnly={!editable}
            value={selected.data.label ?? selected.label}
            onChange={(e) =>
              edit(
                selection.entity === "node"
                  ? {
                      data: {
                        ...selected.data,
                        label: e.target.value || "名称未入力",
                      },
                    }
                  : { label: e.target.value }
              )
            }
          />
        </label>
        {selection.entity === "node" ? (
          <>
            <label>
              種別
              <select
                disabled={!editable}
                value={selected.data.kind}
                onChange={(e) =>
                  edit({
                    data: { ...selected.data, kind: e.target.value },
                  })
                }
              >
                {kinds.map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </label>
            <div className="geometry">
              {["x", "y", "width", "height"].map((key) => (
                <label key={key}>
                  {key}
                  <input
                    type="number"
                    aria-label={key}
                    value={
                      ["x", "y"].includes(key)
                        ? selected.position[key]
                        : selected[key]
                    }
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      edit(
                        ["x", "y"].includes(key)
                          ? {
                              position: {
                                ...selected.position,
                                [key]: v,
                              },
                            }
                          : { [key]: v }
                      );
                    }}
                  />
                </label>
              ))}
            </div>
          </>
        ) : (
          <div className="geometry">
            {[
              ["source", "接続元"],
              ["target", "接続先"],
            ].map(([key, label]) => (
              <label key={key}>
                {label}
                <select
                  aria-label={label}
                  disabled={!editable}
                  value={selected[key]}
                  onChange={(e) => edit({ [key]: e.target.value })}
                >
                  {(crossLayerEdgeIds?.has(selected.id)
                    ? allNodes
                    : graph.nodes
                  ).map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.data.label}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        )}
        {drillTarget && (
          <button onClick={onDrillInto}>
            ドリルダウン: {drillTarget.data.label}
          </button>
        )}
        {relatedRules.map((rule) => (
          <button key={rule.id} onClick={() => onOpenRule(rule.id)}>
            検証を見る: {rule.statement}
          </button>
        ))}
        {editable && (
          <button
            className="danger"
            onClick={() => {
              update((d) => removeItem(d, selection.entity, selected.id));
              setSelection(null);
            }}
          >
            選択対象を削除
          </button>
        )}
        <h3>参照した根拠</h3>
        {selected.data.origin === "proposal" && (
          <p className="muted">
            変更後は未検証です。下の根拠は変更前からの参照情報です。
          </p>
        )}
        <Evidence evidence={selected.data.evidence} />
      </div>
    )}
    <CommentBox
      doc={doc}
      target={target}
      comment={comment}
      setComment={setComment}
      draftTarget={draftTarget}
      commitDraft={commitDraft}
    />
    <details>
      <summary>削除した対象と指摘（{doc.retired.length}）</summary>
      {doc.retired.map((r, i) => (
        <div key={`${r.item.id}-${i}`}>
          <strong>{retiredLabel(r.item)}</strong>
          <small>{r.item.id}</small>
          {doc.comments
            .filter(
              (c) => c.target.view === r.view && c.target.id === r.item.id
            )
            .map((c) => (
              <p key={c.id}>{c.text}</p>
            ))}
        </div>
      ))}
    </details>
    <details open={doc.unresolved.length > 0}>
      <summary>未解決事項（{doc.unresolved.length}）</summary>
      <ul>
        {doc.unresolved.map((s, i) => (
          <li key={i}>{s}</li>
        ))}
      </ul>
    </details>
  </aside>
);

const Status = ({
  storageError,
  conflict,
  pending,
  initial,
  setPending,
  setConflict,
  setMessage,
  dirtyAfterCopy,
  doc,
  message,
}) => (
  <>
    {storageError && (
      <p className="warning" role="alert">
        {storageError}
      </p>
    )}
    {conflict && (
      <section className="warning" aria-label="更新の競合">
        <strong>
          編集を保護しています。現在の内容をAIへ渡し直してください。
        </strong>
        <p>
          AI更新版の基準・版番号・保持すべき記録が一致しないため、自動上書きしていません。
        </p>
        <div className="actions">
          {pending && (
            <button
              onClick={() =>
                download(
                  "ai-update-pending.json",
                  JSON.stringify(pending, null, 2)
                )
              }
            >
              保留中のAI更新を保存
            </button>
          )}
          {initial.raw && (
            <button
              onClick={() =>
                download("previous-browser-draft.json", initial.raw)
              }
            >
              元の下書きを退避
            </button>
          )}
          <button
            onClick={() => {
              setPending(null);
              setConflict(false);
              setMessage(
                "現在の編集を継続します。次のコピーをAIへ渡してください。"
              );
            }}
          >
            現在の編集を続ける
          </button>
        </div>
      </section>
    )}
    {dirtyAfterCopy && (
      <p className="warning" role="alert">
        コピー後に変更があります。更新を受け取る前に、もう一度コピーしてAIへ渡してください。
      </p>
    )}
    {doc.needsReview && (
      <p className="notice">
        モデルを編集しました。用語・BDD・実装変更候補・検証方針はAIの再確認待ちです。
      </p>
    )}
    <p className="message" role="status">
      {message}
    </p>
  </>
);
const App = ({ seed }) => {
  const [initial] = useState(() => load(seed));
  const [doc, setDoc] = useState(initial.document);
  const docRef = useRef(doc);
  const [view, setView] = useState("current");
  const [layer, setLayer] = useState("business");
  const [selection, setSelection] = useState(null);
  const [filter, setFilter] = useState("ALL");
  const [tab, setTab] = useState("model");
  const [verificationFocus, setVerificationFocus] = useState(null);
  const [past, setPast] = useState([]);
  const [future, setFuture] = useState([]);
  const [lastExport, setLastExport] = useState(initial.lastExport);
  const [conflict, setConflict] = useState(initial.conflict);
  const [backup, setBackup] = useState(null);
  const [pending, setPending] = useState(initial.conflict ? seed : null);
  const [storageError, setStorageError] = useState(initial.error);
  const [message, setMessage] = useState("");
  const [copyText, setCopyText] = useState("");
  const [comment, setComment] = useState(initial.saved?.comment ?? "");
  const outputRef = useRef(null);
  const draftTarget = useRef(initial.saved?.draftTarget ?? null);
  const prepared = useRef(null);
  const gesture = useRef(null);
  const seedRef = useRef(
    initial.conflict && initial.saved ? initial.saved.seed : signature(seed)
  );
  const graph = doc.models[view];
  const editable = view === "proposed";
  const selected =
    selection &&
    graph[selection.entity === "node" ? "nodes" : "edges"].find(
      (n) => n.id === selection.id
    );
  let target = selected ? { id: selected.id, view } : { view: "whole" };
  if (tab === "verification") {
    target = verificationFocus
      ? { id: verificationFocus, view: "verification" }
      : { view: "whole" };
  }
  const relatedRules = selected
    ? verificationOf(doc).rules.filter(
        (rule) => rule.model === view && rule.targets.includes(selected.id)
      )
    : [];
  const openRule = (ruleId) => {
    setVerificationFocus(ruleId);
    setTab("verification");
  };
  const { crossLayerEdges, drillTarget, layerEdges, layerKinds, layerNodes } =
    deriveLayerView(graph, layer, selected);
  const crossLayerEdgeIds = new Set(crossLayerEdges.map((e) => e.id));
  const showItem = (item) => {
    setFilter("ALL");
    setSelection(item);
    document.querySelector(".canvas").focus();
  };
  const goToDrillTarget = () => {
    if (!drillTarget) {
      return;
    }
    setLayer(layerOf(drillTarget.data.kind));
    setFilter("ALL");
    setSelection({ entity: "node", id: drillTarget.id });
  };
  const dirtyAfterCopy = lastExport && lastExport.signature !== signature(doc);
  useEffect(() => {
    document.title = doc.title;
  }, [doc.title]);
  useEffect(() => {
    if (conflict) {
      return;
    }
    try {
      localStorage.setItem(
        `domain-studio:${doc.sessionId}`,
        JSON.stringify({
          comment,
          document: doc,
          draftTarget: draftTarget.current,
          lastExport,
          seed: seedRef.current,
        })
      );
      setStorageError("");
    } catch {
      setStorageError(
        "ブラウザに保存できません。「JSONを保存」で内容を退避してください。"
      );
    }
  }, [doc, lastExport, conflict, comment]);
  useEffect(() => {
    const warn = (event) => {
      if (dirtyAfterCopy || storageError || conflict || comment.trim()) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirtyAfterCopy, storageError, conflict, comment]);
  const remember = (value) => {
    // ponytail: retain 100 snapshots; use command history if large models need longer undo.
    setPast((items) => [...items.slice(-99), value]);
    setFuture([]);
  };
  const update = (fn, checkpoint = true) => {
    try {
      const before = docRef.current;
      const next = validateDocument(fn(structuredClone(before)));
      if (signature(before) === signature(next)) {
        return;
      }
      if (checkpoint) {
        remember(before);
      }
      docRef.current = next;
      setDoc(next);
      setMessage("");
    } catch (error) {
      setMessage(error.message);
    }
  };
  const startGesture = () => {
    gesture.current ??= docRef.current;
  };
  const endGesture = () => {
    if (
      gesture.current &&
      signature(gesture.current) !== signature(docRef.current)
    ) {
      remember(gesture.current);
    }
    gesture.current = null;
  };
  const edit = (patch) =>
    update((d) => editItem(d, view, selection.entity, selected.id, patch));
  const undo = () => {
    if (!past.length) {
      return;
    }
    setFuture((items) => [...items, docRef.current]);
    const next = past.at(-1);
    setPast((items) => items.slice(0, -1));
    docRef.current = next;
    setDoc(next);
  };
  const redo = () => {
    if (!future.length) {
      return;
    }
    setPast((items) => [...items, docRef.current]);
    const next = future.at(-1);
    setFuture((items) => items.slice(0, -1));
    docRef.current = next;
    setDoc(next);
  };
  const onNodesChange = (changes) => {
    const useful = changes.filter(
      (c) =>
        (c.type === "position" && c.position) ||
        (c.type === "dimensions" && c.resizing !== undefined)
    );
    if (!useful.length) {
      return;
    }
    startGesture();
    update((d) => {
      for (const change of useful) {
        const node = d.models[view].nodes.find((n) => n.id === change.id);
        if (node && change.position) {
          node.position = change.position;
        }
        if (node && change.dimensions) {
          Object.assign(node, change.dimensions);
        }
      }
      return d;
    }, false);
    if (useful.some((c) => c.dragging === false || c.resizing === false)) {
      endGesture();
    }
  };
  const connect = ({ source, target: to }) => {
    if (!editable || !source || !to) {
      return;
    }
    update((d) => {
      d.models.proposed.edges.push({
        data: { evidence: [], origin: "proposal" },
        id: uid(),
        label: "条件未確認",
        source,
        target: to,
      });
      d.needsReview = true;
      return d;
    });
  };
  const addNode = () => {
    const newId = uid();
    const { kind, label } = NEW_NODE_DEFAULTS[layer];
    update((d) => {
      d.models.proposed.nodes.push({
        data: {
          evidence: [],
          kind,
          label,
          origin: "proposal",
        },
        height: 100,
        id: newId,
        position: { x: 80 + d.models.proposed.nodes.length * 20, y: 160 },
        width: 180,
      });
      d.needsReview = true;
      return d;
    });
    setSelection({ entity: "node", id: newId });
  };
  const commitDraft = () => {
    if (comment.trim()) {
      update((d) => {
        d.comments.push({
          id: uid(),
          target: draftTarget.current ?? target,
          text: comment.trim(),
        });
        return d;
      });
      setComment("");
      draftTarget.current = null;
    }
    return docRef.current;
  };
  const prepareCopy = async () => {
    const document = commitDraft();
    const exportId = uid();
    const content = feedback(document, exportId);
    const record = { id: exportId, signature: signature(document) };
    prepared.current = record;
    setCopyText(content);
    try {
      await navigator.clipboard.writeText(content);
      setLastExport(record);
      setMessage(
        "コピーしました。チャットへ貼り付けてください（送信はまだ確認されていません）。"
      );
    } catch {
      setMessage(
        "自動コピーできません。下の選択された回答をCtrl+C / ⌘Cでコピーしてください。"
      );
      requestAnimationFrame(() => {
        outputRef.current?.focus();
        outputRef.current?.select();
      });
    }
  };
  const restoreBackup = () => {
    download(
      "before-restore.json",
      JSON.stringify(
        { document: commitDraft(), format: "domain-studio-backup-v1" },
        null,
        2
      )
    );
    seedRef.current = signature(seed);
    const restored = withRevisionHistory(backup, docRef.current);
    docRef.current = restored;
    setDoc(restored);
    setLastExport(null);
    setPast([]);
    setFuture([]);
    setSelection(null);
    setVerificationFocus(null);
    setConflict(false);
    setPending(null);
    setMessage(
      "保存JSONを復元しました。必要に応じてAIへコピーし直してください。"
    );

    setBackup(null);
  };
  const importDocument = async (event) => {
    const [file] = event.target.files;
    if (!file) {
      return;
    }
    try {
      if (file.size > 10_000_000) {
        throw new Error("JSONは10MB以下にしてください");
      }
      const parsed = JSON.parse(await file.text());
      if (parsed.format === "domain-studio-backup-v1") {
        const restored = validateDocument(parsed.document);
        if (restored.sessionId !== doc.sessionId) {
          throw new Error("別セッションの保存JSONです");
        }
        setBackup(restored);
        return;
      }
      const incoming = validateDocument(parsed);
      if (incoming.sessionId !== doc.sessionId) {
        throw new Error("別セッションです。別のHTMLで開いてください");
      }
      const result = reconcile(incoming, {
        document: commitDraft(),
        lastExport,
        seed: seedRef.current,
      });
      if (result.conflict) {
        setPending(incoming);
        setConflict(true);
        setMessage(
          "基準版・版番号・コピー後の編集、または保持すべき記録が一致しません。現在の編集をAIへ渡し直してください。"
        );
      } else {
        seedRef.current = signature(incoming);
        docRef.current = result.document;
        setDoc(result.document);
        setLastExport(result.lastExport);
        setPast([]);
        setFuture([]);
        setSelection(null);
        setVerificationFocus(null);
        setConflict(false);
        setPending(null);
        setMessage("AI更新版を取り込みました。");
      }
    } catch (error) {
      setMessage(`取り込めません。${error.message}`);
    } finally {
      event.target.value = "";
    }
  };
  let storageStatus = "ブラウザ下書き保存";
  if (conflict) {
    storageStatus = "下書き保護中";
  }
  if (storageError) {
    storageStatus = "保存に問題あり";
  }
  const files = artifacts(doc);
  const artifactName = {
    bdd: "scenarios.feature",
    changes: "changes.md",
    glossary: "glossary.md",
    model: "model.md",
    verification: "verification.md",
  }[tab];
  const visibleNodes = layerNodes.filter(
    (n) => filter === "ALL" || n.data.kind === filter
  );
  const visibleIds = new Set(visibleNodes.map((n) => n.id));
  return (
    <main>
      <header className="topbar">
        <div>
          <h1>{doc.title}</h1>
          <p>
            {doc.repository.name}{" "}
            <span className="revision">
              {doc.repository.revision.slice(0, 12)}
            </span>
            <span className="revision">
              セッション: {doc.sessionId} · 版: {doc.revision}
            </span>
          </p>
        </div>
        <div className="actions">
          <button
            onClick={() =>
              download(
                `${doc.sessionId}-${doc.revision}.json`,
                JSON.stringify(
                  {
                    document: commitDraft(),
                    format: "domain-studio-backup-v1",
                  },
                  null,
                  2
                )
              )
            }
          >
            JSONを保存
          </button>
          <label className="file-button">
            JSONを読み込む
            <input
              type="file"
              accept=".json,application/json"
              onChange={importDocument}
            />
          </label>
          <button className="primary" onClick={prepareCopy}>
            指摘・モデルをコピー
          </button>
        </div>
      </header>
      {backup && (
        <section className="warning" aria-label="保存版の復元">
          <p>
            現在の内容をJSONに退避して、保存版（{backup.revision}
            ）を復元します。
          </p>
          <button onClick={restoreBackup}>退避して保存版を復元</button>
          <button onClick={() => setBackup(null)}>復元をキャンセル</button>
        </section>
      )}
      <div className="statusline">
        <span>{doc.scope}</span>
        <span>
          {doc.revision} · {storageStatus}
        </span>
      </div>
      <Status
        storageError={storageError}
        conflict={conflict}
        pending={pending}
        initial={initial}
        setPending={setPending}
        setConflict={setConflict}
        setMessage={setMessage}
        dirtyAfterCopy={dirtyAfterCopy}
        doc={doc}
        message={message}
      />
      <nav className="tabs" aria-label="ワークスペース">
        {[
          ["model", "モデルをレビュー"],
          ["glossary", "用語辞書"],
          ["bdd", "BDD草案"],
          ["changes", "実装変更候補"],
          ["verification", "検証"],
        ].map(([id, label]) => (
          <button key={id} aria-pressed={tab === id} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </nav>
      {tab === "model" ? (
        <>
          <section className="toolbar" aria-label="図の操作">
            <div className="segmented">
              {["current", "proposed"].map((v) => (
                <button
                  key={v}
                  aria-pressed={view === v}
                  onClick={() => {
                    setView(v);
                    setSelection(null);
                  }}
                >
                  {names[v]}
                </button>
              ))}
            </div>
            <div className="segmented" role="group" aria-label="レイヤー">
              {LAYERS.map((l) => (
                <button
                  key={l.id}
                  aria-pressed={layer === l.id}
                  onClick={() => {
                    setLayer(l.id);
                    setFilter("ALL");
                    setSelection(null);
                  }}
                >
                  {l.label}
                </button>
              ))}
            </div>
            <label>
              種別
              <select
                aria-label="種別フィルター"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              >
                <option value="ALL">すべて</option>
                {layerKinds.map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </label>
            <button onClick={undo} disabled={!past.length}>
              元に戻す
            </button>
            <button onClick={redo} disabled={!future.length}>
              やり直す
            </button>
            <button onClick={addNode} disabled={!editable}>
              要素を追加
            </button>
            <button
              disabled={!editable || layerNodes.length < 2}
              onClick={() =>
                connect({
                  source: layerNodes[0].id,
                  target: layerNodes[1].id,
                })
              }
            >
              関係を追加
            </button>
            <span className="muted">
              {editable
                ? "改善案を直接編集できます"
                : "現状の訂正は右側に指摘してください"}
            </span>
          </section>
          {layer === "business" && (
            <BusinessDiagrams graph={graph} onSelect={showItem} />
          )}
          {layer === "architecture" && (
            <ArchitectureDelta
              models={doc.models}
              onSelect={(side, item) => {
                setView(side);
                showItem(item);
              }}
            />
          )}
          <div className="workspace">
            <section
              className="canvas"
              tabIndex={-1}
              aria-label={`${names[view]}の${LAYERS.find((l) => l.id === layer).label}`}
            >
              <ReactFlow
                key={`${view}-${layer}`}
                nodeTypes={nodeTypes}
                nodes={visibleNodes.map((n) => ({
                  data: {
                    endGesture,
                    kind: n.data.kind,
                    label: n.data.label,
                    origin: n.data.origin,
                    startGesture,
                  },
                  height: n.height,
                  id: n.id,
                  position: n.position,
                  selected: selection?.id === n.id,
                  style: { height: n.height, width: n.width },
                  type: "domain",
                  width: n.width,
                }))}
                edges={layerEdges
                  .filter(
                    (e) => visibleIds.has(e.source) && visibleIds.has(e.target)
                  )
                  .map((e) => ({
                    id: e.id,
                    label: e.label,
                    markerEnd: { type: MarkerType.ArrowClosed },
                    selected: selection?.id === e.id,
                    source: e.source,
                    style: selection?.id === e.id
                      ? { stroke: "#17645b", strokeWidth: 3.5 }
                      : { stroke: "#50676b", strokeWidth: 1.6 },
                    target: e.target,
                  }))}
                onNodesChange={onNodesChange}
                onNodeDragStart={startGesture}
                onNodeDragStop={endGesture}
                onNodeClick={(_, n) =>
                  setSelection({ entity: "node", id: n.id })
                }
                onEdgeClick={(_, e) =>
                  setSelection({ entity: "edge", id: e.id })
                }
                onPaneClick={() => setSelection(null)}
                onConnect={connect}
                nodesConnectable={editable}
                deleteKeyCode={null}
                fitView
                minZoom={0.15}
                maxZoom={2}
              >
                <FitOnResize />
                <Background gap={24} color="#d2dddd" />
                <Controls showInteractive={false} />
              </ReactFlow>
            </section>
            <Inspector
              doc={doc}
              graph={{
                edges: [...layerEdges, ...crossLayerEdges],
                nodes: layerNodes,
              }}
              allNodes={graph.nodes}
              crossLayerEdgeIds={crossLayerEdgeIds}
              kinds={layerKinds}
              selected={selected}
              selection={selection}
              setSelection={setSelection}
              view={view}
              editable={editable}
              edit={edit}
              update={update}
              target={target}
              comment={comment}
              setComment={setComment}
              draftTarget={draftTarget}
              commitDraft={commitDraft}
              drillTarget={drillTarget}
              onDrillInto={goToDrillTarget}
              relatedRules={relatedRules}
              onOpenRule={openRule}
            />
          </div>
        </>
      ) : null}
      {tab === "verification" && (
        <VerificationPanel
          doc={doc}
          focus={verificationFocus}
          setFocus={setVerificationFocus}
        >
          <h2>
            {verificationFocus
              ? `指摘の対象: ${verificationFocus}`
              : "全体への指摘"}
          </h2>
          <CommentBox
            doc={doc}
            target={target}
            comment={comment}
            setComment={setComment}
            draftTarget={draftTarget}
            commitDraft={commitDraft}
          />
        </VerificationPanel>
      )}
      {["glossary", "bdd", "changes"].includes(tab) && (
        <section className="artifacts">
          <h2>
            {
              {
                bdd: "Gherkinシナリオ草案",
                changes: "実装変更候補",
                glossary: "ユビキタス言語辞書",
              }[tab]
            }
          </h2>
          <p>
            内容の訂正・追加は全体への指摘としてAIに渡してください。合意とコードの確認を区別して更新します。
          </p>
          <pre>{files[artifactName]}</pre>
        </section>
      )}
      <footer>
        <button onClick={() => download(artifactName, files[artifactName])}>
          {artifactName}を保存
        </button>
        <span className="muted">
          単一HTML・外部通信なし ／ 根拠と合意を分けて記録
        </span>
      </footer>
      {copyText && (
        <section className="export">
          <h2>AIへ渡すMarkdown</h2>
          <p>図のJSONも含め、全体をコピーしてチャットへ貼り付けてください。</p>
          <textarea
            aria-label="AIへ渡すMarkdown"
            ref={outputRef}
            value={copyText}
            readOnly
            rows={8}
          />
          <button
            onClick={() => {
              setLastExport(prepared.current);
              setMessage(
                "手動コピーを記録しました。チャットへの貼り付けは別操作です。"
              );
            }}
          >
            手動でコピーしたことを記録
          </button>
        </section>
      )}
    </main>
  );
};
try {
  const seed = validateDocument(
    JSON.parse(document.querySelector("#studio-document").textContent)
  );
  createRoot(document.querySelector("#root")).render(<App seed={seed} />);
} catch (error) {
  document.querySelector("#root").textContent =
    `モデルを開けません。生成元JSONを確認してください。${error.message}`;
}
