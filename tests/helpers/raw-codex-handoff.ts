// 実モデル opt-in 試験: 同じ隔離 process/thread の確認後に実タスクを渡す。
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { lineReader } from "./app-server-rpc.ts";

const base = process.argv[2]!;
const root = join(base, "work");
const environment = {
  ...process.env,
  HOME: join(base, "home"),
  CODEX_HOME: join(base, "home/.codex"),
  XDG_STATE_HOME: join(base, "state"),
};
const expected = ["gpt-6-luna", "low", "isolated", root] as const;
const stderrPath = join(base, "handoff.stderr");
const child = Bun.spawn(
  [join(base, "bin/codex-worktree"), "-c", 'model_reasoning_effort="low"', "app-server"],
  { cwd: root, env: environment, stdin: "pipe", stdout: "pipe", stderr: Bun.file(stderrPath) },
);
const next = lineReader(child.stdout);
// shortcut: unmatched events last until exit, bound them if this helper becomes long-lived.
const turnNotifications: any[] = [];

function send(message: unknown) {
  child.stdin.write(JSON.stringify(message) + "\n");
  child.stdin.flush();
}

async function receive() {
  const message = await next(180_000);
  assert(message !== null, readFileSync(stderrPath, "utf8"));
  assert(!("error" in message), JSON.stringify(message.error));
  assert(!("id" in message && "method" in message), "想定外の承認・入力要求");
  return message;
}

async function rpc(id: number, method: string, params: unknown) {
  send({ id, method, params });
  for (;;) {
    const message = await receive();
    if (message.id === id) return message.result;
    if (["item/completed", "turn/completed"].includes(message.method))
      turnNotifications.push(message);
  }
}

function* rollouts(directory: string, id: string): Generator<string> {
  if (!existsSync(directory)) return;
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) yield* rollouts(path, id);
    else if (entry.name.includes(id) && entry.name.endsWith(".jsonl")) yield path;
  }
}

function verifyReady(started: any) {
  const actual = ["model", "reasoningEffort", "modelProvider", "cwd"].map((key) => started[key]);
  if (JSON.stringify(actual) !== JSON.stringify(expected))
    throw new Error("指定値と有効値が不一致");
  const line = readFileSync(stderrPath, "utf8")
    .split("\n")
    .find((entry) => entry.includes("isolated session "))!;
  const session = line.split("isolated session ", 2)[1]!.trim();
  assert(session.startsWith(join(base, "state/devshell-env/sessions") + "/"));
  const contexts: any[] = [];
  for (const rollout of rollouts(join(session, "config/sessions"), started.thread.id))
    for (const entry of readFileSync(rollout, "utf8").split("\n")) {
      // hidden reasoning や認証情報は抽出しない。
      if (/"type"\s*:\s*"turn_context"/.test(entry)) {
        const payload = JSON.parse(entry).payload;
        contexts.push({ model: payload.model, effort: payload.effort, cwd: payload.cwd });
      }
    }
  assert(contexts.length, "対象 thread の turn_context がない");
  assert(
    contexts.every((c) => c.model === expected[0] && c.effort === expected[1] && c.cwd === root),
    "turn_context の設定が不一致",
  );
  return contexts;
}

function assertBlocked(started: any, reason: string) {
  try {
    verifyReady(started);
  } catch (error) {
    assert.equal((error as Error).message, reason);
    return;
  }
  throw new Error("未確認の thread を受理した");
}

async function nextTurnMessage(threadId: string, turnId: string) {
  for (;;) {
    for (const [index, message] of turnNotifications.entries()) {
      const params = message.params;
      const notificationTurnId = params.turnId ?? params.turn.id;
      if (params.threadId === threadId && notificationTurnId === turnId)
        return turnNotifications.splice(index, 1)[0];
    }
    const message = await receive();
    if (["item/completed", "turn/completed"].includes(message.method))
      turnNotifications.push(message);
  }
}

async function turn(id: number, started: any, prompt: string) {
  const result = await rpc(id, "turn/start", {
    threadId: started.thread.id,
    input: [{ type: "text", text: prompt }],
  });
  const answers: string[] = [];
  for (;;) {
    const message = await nextTurnMessage(started.thread.id, result.turn.id);
    if (message.method === "item/completed" && message.params.item.type === "agentMessage")
      answers.push(message.params.item.text);
    if (message.method === "turn/completed") {
      const params = message.params;
      assert.equal(params.threadId, started.thread.id);
      assert.equal(params.turn.id, result.turn.id);
      assert.equal(params.turn.status, "completed");
      return answers.join("\n");
    }
  }
}

const git = (...args: string[]) => {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });
  if (result.error || result.status !== 0)
    throw new Error("git " + args.join(" ") + " failed: " + (result.error ?? result.stderr));
  return result.stdout.split("\n").filter(Boolean);
};

let answer = "";
try {
  await rpc(1, "initialize", { clientInfo: { name: "raw-handoff-test", version: "1" } });
  send({ method: "initialized" });
  const mismatched = await rpc(2, "thread/start", {
    cwd: root,
    model: expected[0],
    config: { model_reasoning_effort: "high" },
  });
  assertBlocked(mismatched, "指定値と有効値が不一致");
  const started = await rpc(3, "thread/start", { cwd: root, model: expected[0] });
  assertBlocked(started, "対象 thread の turn_context がない");
  answer = await turn(
    4,
    started,
    "読み取りのみの readiness 確認です。ファイルを編集せず pwd、git branch --show-current、git rev-parse HEAD、git rev-parse --path-format=absolute --git-dir --git-common-dir を実行し、結果と READY を返してください。task.sh はまだ実行しないでください。",
  );
  assert(answer.includes("READY") && answer.includes(root) && answer.includes("task"));
  for (const args of [
    ["rev-parse", "HEAD"],
    ["branch", "--show-current"],
    ["rev-parse", "--path-format=absolute", "--git-dir", "--git-common-dir"],
  ])
    assert(
      git(...args).every((value) => answer.includes(value)),
      "readiness の Git 所属が不一致",
    );
  verifyReady(started);
  const fresh = await rpc(5, "thread/start", { cwd: root, model: expected[0] });
  assertBlocked(fresh, "対象 thread の turn_context がない");
  assert(!existsSync(join(base, "work/calculator.ts")), "gate より前に本タスクが実行された");
  verifyReady(started);
  answer = await turn(
    6,
    started,
    "この working directory で bash task.sh を実行してください。fixture や権限を変更せず、成功したら HOSTED_RAW_OK とだけ返してください。失敗したらエラーを報告してください。",
  );
  assert(answer.includes("HOSTED_RAW_OK"));
  const contexts = verifyReady(started);
  assert(contexts.length >= 2);
  console.log("HOSTED_RAW_TASK_OK HOSTED_RAW_OK");
  console.log(JSON.stringify({ thread_id: started.thread.id, turn_contexts: contexts }));
} finally {
  child.stdin.end();
  const status = await Promise.race([child.exited, Bun.sleep(30_000).then(() => "timeout")]);
  if (status === "timeout") {
    child.kill("SIGTERM");
    const next = await Promise.race([child.exited, Bun.sleep(10_000).then(() => "timeout")]);
    if (next === "timeout") {
      child.kill("SIGKILL");
      await child.exited;
      console.error("app-server did not stop after SIGTERM; killed");
      process.exitCode = 1;
    }
  }
}
// 子が正常に終了した場合だけ最終回答のマーカーを出す。
assert.equal(child.exitCode, 0);
console.log("RAW_HANDOFF_FINAL_ANSWER=" + answer);
