const node = (id, label, x) => ({
  data: { evidence: [], kind: "COMMAND", label, origin: "inference" },
  height: 90,
  id,
  position: { x, y: 80 },
  width: 180,
});
const layerNode = (id, kind, label, y, extra = {}) => ({
  data: { evidence: [], kind, label, origin: "inference", ...extra },
  height: 90,
  id,
  position: { x: 40, y },
  width: 180,
});

export const example = () => {
  const graph = {
    edges: [
      {
        data: { evidence: [], origin: "inference" },
        id: "request-accept",
        label: "有効な依頼",
        source: "request",
        target: "accept",
      },
    ],
    nodes: [
      node("request", "依頼する", 40),
      node("accept", "受諾する", 360),
      layerNode("accept-module", "MODULE", "受付モジュール", 260, {
        drillInto: "accept-stage",
      }),
      layerNode("accept-stage", "STAGE", "受諾ステージ", 440, {
        drillInto: "accept",
      }),
    ],
  };
  return {
    basedOn: null,
    changes: [],
    comments: [],
    glossary: [],
    models: {
      current: structuredClone(graph),
      proposed: structuredClone(graph),
    },
    repository: { name: "example/project", revision: "0".repeat(40) },
    retired: [],
    revision: "r1",
    scenarios: [],
    schemaVersion: 2,
    scope: "実装未確認の説明用モデル",
    sessionId: "example-session",
    title: "架空の依頼業務",
    unresolved: ["業務ルールを確認する"],
  };
};

export const orderedExample = ({
  multipleCommands = false,
  branch = false,
  multipleReads = false,
} = {}) => {
  const d = example();
  const g = d.models.current;
  const add = (id, label, kind, x, y, data = {}) => {
    const item = layerNode(id, kind, label, y, data);
    item.position.x = x;
    g.nodes.push(item);
  };
  add("check", "内容を確認する", "PROCESS", 360, 420, {
    processStep: { order: 2, actor: "担当者", input: "申請書", output: "結果" },
  });
  add("apply", "申請する", "PROCESS", 40, 420, {
    processStep: { order: 1, actor: "申請者", input: "原票", output: "申請書" },
  });
  add("read", "申請一覧", "READ_MODEL", 680, 245, { eventStage: 1 });
  add("done", "申請を受理した", "EVENT", 360, 245, { eventStage: 1 });
  add("start", "申請を受け付ける", "COMMAND", 40, 245, { eventStage: 1 });
  add("user", "申請者", "ACTOR", 40, 580);
  add("desk", "受付窓口", "ACTOR", 360, 580);
  const link = (id, source, target, label, extra = {}) =>
    g.edges.push({
      id,
      source,
      target,
      label,
      data: { origin: "inference", evidence: [], ...extra },
    });
  if (multipleCommands) {
    add("withdraw", "申請を取り下げる", "COMMAND", 40, 900, { eventStage: 1 });
    add("withdrawn", "申請を取り下げた", "EVENT", 360, 900, { eventStage: 1 });
    add("withdrawals", "取下げ履歴", "READ_MODEL", 680, 900, { eventStage: 1 });
    link("cancel", "withdraw", "withdrawn", "取下げ");
    link("archive", "withdrawn", "withdrawals", "履歴に追加");
  }
  if (branch) {
    add("notified", "受付通知を送信した", "EVENT", 360, 740, { eventStage: 1 });
    add("history", "通知履歴", "READ_MODEL", 680, 740, { eventStage: 1 });
    link("notify", "start", "notified", "通知");
    link("log", "notified", "history", "履歴に記録");
  }
  if (multipleReads) {
    add("totals", "日別の受付件数", "READ_MODEL", 680, 420, { eventStage: 1 });
    link("count", "done", "totals", "集計");
  }
  link("record", "done", "read", "反映");
  link("acceptance", "start", "done", "受理");
  link("reply", "desk", "user", "受付番号を返す", { messageOrder: 2 });
  link("send", "user", "desk", "申請書を送る", { messageOrder: 1 });
  return d;
};
