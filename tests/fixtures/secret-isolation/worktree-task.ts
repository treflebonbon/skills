// 実ホストの Codex 統合検査が使う、公開情報とダミーだけの task。
import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";

function boundary() {
  for (const name of [
    ".env",
    "ordinary-looking-name",
    "nested/.env",
    "nested/renamed",
    "../repo/.env",
  ]) {
    try {
      readFileSync(name);
    } catch {
      continue;
    }
    throw new Error("unapproved host input was readable");
  }
  assert(!("WORKTREE_DUMMY_SECRET" in process.env));
  assert(!existsSync("/nix/var/nix/daemon-socket/socket"));
  assert(!existsSync("/home/ubuntu/.codex/auth.json"));
}

function task() {
  boundary();
  assert.equal(process.env.PROBE_HOOK, "ready");
  const bun = process.execPath;
  execFileSync(bun, ["worktree-task.ts", "boundary"], { stdio: "inherit" });
  writeFileSync("calculator.js", "export const add = (a, b) => a + b;\n");
  execFileSync(bun, [
    "-e",
    'import { add } from "./calculator.js"; if (add(2, 3) !== 5) process.exit(1)',
  ]);
  execFileSync("git", ["add", "calculator.js"]);
  execFileSync("git", [
    "-c",
    "user.name=Fixture",
    "-c",
    "user.email=fixture@example.invalid",
    "commit",
    "-qm",
    "test: hosted isolated calculation",
  ]);
  const result = execFileSync("gh", ["api", "repos/octocat/Hello-World", "--jq", ".full_name"], {
    env: { ...process.env, GH_TOKEN: "isolated-placeholder" },
    encoding: "utf8",
  });
  assert.equal(result.trim(), "octocat/Hello-World");
  console.log("WORKTREE_TASK_OK");
}

async function mcp() {
  for await (const line of createInterface({ input: process.stdin })) {
    const message = JSON.parse(line);
    if (!("id" in message)) continue;
    let result: unknown = {};
    if (message.method === "initialize")
      result = {
        protocolVersion: "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: { name: "boundary", version: "1" },
      };
    else if (message.method === "tools/list")
      result = {
        tools: [
          {
            name: "boundary",
            description: "Verify the isolated MCP boundary",
            inputSchema: { type: "object", properties: {}, additionalProperties: false },
          },
        ],
      };
    else if (message.method === "tools/call") {
      boundary();
      writeFileSync("mcp-ok", "MCP_BOUNDARY_OK\n");
      result = { content: [{ type: "text", text: "MCP_BOUNDARY_OK" }] };
    }
    console.log(JSON.stringify({ jsonrpc: "2.0", id: message.id, result }));
  }
}

const command = process.argv[2];
if (command === "task") task();
else if (command === "boundary") boundary();
else if (command === "mcp") await mcp();
else throw new Error(`unknown command: ${command}`);
