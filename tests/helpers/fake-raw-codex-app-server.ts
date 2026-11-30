// raw-codex-handoff.bats 用の app-server fixture。標準入力の JSON-RPC に固定の応答を返す。
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync } from "node:fs";
import { createInterface } from "node:readline";
import { dirname, join } from "node:path";

assert.deepEqual(process.argv.slice(2), ["-c", 'model_reasoning_effort="low"', "app-server"]);

const work = process.cwd();
const base = dirname(work);
const session = join(base, "state/devshell-env/sessions/fake-session");
const sessionDirectory = join(session, "config/sessions");
mkdirSync(sessionDirectory, { recursive: true });
console.error(`isolated session ${session}`);

const send = (message: unknown) => console.log(JSON.stringify(message));
const reply = (request: any, result: unknown) => send({ id: request.id, result });

function started(threadId: string, effort = "low") {
  return {
    thread: {
      cliVersion: "fixture",
      createdAt: 0,
      cwd: work,
      ephemeral: true,
      id: threadId,
      modelProvider: "isolated",
      preview: "fixture",
      projectId: null,
      sessionId: "fake-session",
      source: "appServer",
      status: { type: "idle" },
      turns: [],
      updatedAt: 0,
    },
    approvalPolicy: "never",
    approvalsReviewer: "user",
    cwd: work,
    model: "gpt-6-luna",
    reasoningEffort: effort,
    modelProvider: "isolated",
    sandbox: { type: "workspaceWrite", writableRoots: [work] },
  };
}

const item = (threadId: string, turnId: string, text: string) =>
  send({
    method: "item/completed",
    params: {
      completedAtMs: 0,
      threadId,
      turnId,
      item: { id: `message-${turnId}`, type: "agentMessage", text },
    },
  });

const completed = (threadId: string, turnId: string) =>
  send({
    method: "turn/completed",
    params: {
      threadId,
      turn: { id: turnId, items: [], itemsView: "full", status: "completed" },
    },
  });

const addTurnContext = (threadId: string) =>
  appendFileSync(
    join(sessionDirectory, `rollout-${threadId}.jsonl`),
    JSON.stringify({
      type: "turn_context",
      payload: { model: "gpt-6-luna", effort: "low", cwd: work },
    }) + "\n",
  );

let threadStarts = 0;
for await (const line of createInterface({ input: process.stdin })) {
  if (!line.trim()) continue;
  const request = JSON.parse(line);
  const method = request.method;
  if (method === "initialize") {
    reply(request, {
      codexHome: join(base, "home/.codex"),
      platformFamily: "unix",
      platformOs: "linux",
      userAgent: "codex/fixture",
    });
  } else if (method === "thread/start") {
    threadStarts += 1;
    if (threadStarts === 1) reply(request, started("mismatch-thread", "high"));
    else if (threadStarts === 2) reply(request, started("target-thread"));
    else reply(request, started("fresh-thread"));
  } else if (method === "turn/start") {
    const turnId = request.id === 4 ? "readiness-turn" : "task-turn";
    addTurnContext(request.params.threadId);
    item("other-thread", turnId, "OTHER_THREAD_MESSAGE");
    item("target-thread", "old-turn", "OLD_TURN_MESSAGE");
    if (turnId === "readiness-turn") {
      const values: string[] = [];
      for (const args of [
        ["rev-parse", "HEAD"],
        ["branch", "--show-current"],
        ["rev-parse", "--path-format=absolute", "--git-dir", "--git-common-dir"],
      ])
        values.push(
          ...spawnSync("git", args, { cwd: work, encoding: "utf8" })
            .stdout.split("\n")
            .filter(Boolean),
        );
      item("target-thread", turnId, `READY ${work} task plus fixture ${values.join(" ")}`);
    } else item("target-thread", turnId, "HOSTED_RAW_OK");
    completed("target-thread", turnId);
    completed("other-thread", turnId);
    completed("target-thread", "old-turn");
    reply(request, { turn: { id: turnId, items: [], itemsView: "full", status: "inProgress" } });
  }
}
