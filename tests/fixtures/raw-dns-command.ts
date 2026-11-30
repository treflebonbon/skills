// 変更前の UDP DNS wire 結果を、Unix socket の HTTP protocol を変えずに採取する。
import { strict as assert } from "node:assert";
import { createSocket, type Socket } from "node:dgram";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";

const requests: { host: string; type: number }[] = [];
const directory = mkdtempSync("/tmp/raw-dns-");
const path = join(directory, "socket");
const authority = Bun.serve({
  unix: path,
  async fetch(request) {
    assert.equal(new URL(request.url).pathname, "/resolve");
    const data = (await request.json()) as { host: string; type: number };
    requests.push(data);
    const addresses: Record<number, string[]> = { 1: ["192.0.2.1"], 28: ["2001:db8::1"] };
    return new Response(JSON.stringify(addresses[data.type]));
  },
});

function question(kind: number, count = 1) {
  const header = Buffer.alloc(12);
  header.writeUInt16BE(123, 0);
  header.writeUInt16BE(0x0100, 2);
  header.writeUInt16BE(count, 4);
  const tail = Buffer.alloc(4);
  tail.writeUInt16BE(kind, 0);
  tail.writeUInt16BE(1, 2);
  return Buffer.concat([header, Buffer.from("\x07EXample\x07invalid\x00", "latin1"), tail]);
}

const open = () => createSocket("udp4");
const next = (client: Socket, ms: number) =>
  new Promise<Buffer | undefined>((done) => {
    const timer = setTimeout(() => (client.off("message", onMessage), done(undefined)), ms);
    const onMessage = (message: Buffer) => (clearTimeout(timer), done(message));
    client.once("message", onMessage);
  });

async function query(client: Socket, kind: number) {
  const packet = question(kind);
  const deadline = performance.now() + 5000;
  while (performance.now() < deadline) {
    client.send(packet, 53, "127.0.0.1");
    for (;;) {
      const response = await next(client, 100);
      if (!response) break;
      if (
        response.subarray(0, 2).equals(packet.subarray(0, 2)) &&
        response.subarray(12, packet.length).equals(packet.subarray(12))
      )
        return response.toString("hex");
    }
  }
  throw new Error("DNS bridge did not reply");
}

// Resends can leave duplicate replies queued on the first socket.
const bridge = Bun.spawn([...process.argv.slice(2), "--dns", path], {
  stdout: "inherit",
  stderr: "inherit",
});
const client = open();
const ignored = open();
try {
  const observed: Record<string, unknown> = {};
  for (const kind of [1, 28, 16]) observed[String(kind)] = await query(client, kind);
  for (const count of [0, 2]) {
    ignored.send(question(1, count), 53, "127.0.0.1");
    assert.equal(await next(ignored, 100), undefined, `answered a query with QDCOUNT=${count}`);
  }
  observed.ignoredQuestionCounts = [0, 2];
  assert(
    requests.every((request) => request.host === "example.invalid"),
    JSON.stringify(requests),
  );
  assert.deepEqual(new Set(requests.map((request) => request.type)), new Set([1, 28]));
  const sorted = Object.fromEntries(Object.entries(observed).sort(([a], [b]) => (a < b ? -1 : 1)));
  console.log("RAW_DNS " + JSON.stringify(sorted));
} finally {
  bridge.kill();
  await bridge.exited;
  client.close();
  ignored.close();
  await authority.stop(true);
  rmSync(directory, { recursive: true, force: true });
}
process.exit(0);
