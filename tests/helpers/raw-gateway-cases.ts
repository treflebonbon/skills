// raw gateway の公開 socket を実際の HTTP で検査する。Bats から `lib/bun/run run <this> <case> ...` で呼ぶ。
import { execFileSync, spawn } from "node:child_process";
import { strict as assert } from "node:assert";
import { connect } from "node:net";
import http from "node:http";
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { bridgeStartup } from "../../lib/bun/raw-isolation.ts";
import { withGatewayScope, type GatewayOptions, type Service } from "../../lib/bun/raw-gateway.ts";

const root = resolve(import.meta.dir, "../..");
const runtime = join(root, "lib/bun");
const [name, ...args] = process.argv.slice(2);

const policy = (review: string, reviewed = "a".repeat(40)) => ({
  repository: "example/public",
  branch: "task",
  default_branch: "main",
  reviewed_commit: reviewed,
  automation: "no-project-secrets",
  review,
});

function send(socket: string, method: string, path: string, body?: string, headers = {}) {
  return new Promise<{ status: number; body: string }>((done, fail) => {
    const request = http.request({
      socketPath: socket,
      method,
      path,
      headers: { host: "api.github.com", ...headers },
    });
    request.on("connect", (response, connection) => {
      connection.destroy();
      done({ status: response.statusCode!, body: "" });
    });
    request.on("response", (response) => {
      const chunks: Buffer[] = [];
      response.on("data", (chunk) => chunks.push(chunk));
      response.on("end", () =>
        done({ status: response.statusCode!, body: Buffer.concat(chunks).toString() }),
      );
    });
    request.on("error", fail);
    request.end(body);
  });
}

async function withService<T>(
  service: Service,
  options: GatewayOptions,
  run: (socket: string) => Promise<T>,
) {
  return withGatewayScope(async (start) =>
    run(join(await start(service, options), "service.sock")),
  );
}

const cases: Record<string, () => Promise<void>> = {
  async "github-routes"() {
    const github = policy("dummy reviewed fixture");
    await withService("github", { githubPolicy: github }, async (socket) => {
      for (const [method, path, expected] of [
        ["GET", "/repos/example/public", 200],
        ["GET", "/repos/other/private", 403],
        ["GET", "/repos/example/public/actions/secrets", 403],
        ["GET", "/repos/example/public/actions/runs/1/logs", 403],
        ["GET", "/repos/example/public/contents/.env", 403],
        ["POST", "/graphql", 403],
        ["POST", "/repos/example/public/actions/workflows/a/dispatches", 403],
        ["PUT", "/repos/example/public/pulls/1/merge", 403],
        ["PATCH", "/repos/example/public/pulls/1", 403],
        ["CONNECT", "api.github.com:443", 403],
      ] as const) {
        const response = await send(socket, method, path, undefined, {
          authorization: "Bearer dummy-not-forwarded",
        });
        assert.equal(response.status, expected, `${method} ${path}`);
        assert(!response.body.includes("dummy-not-forwarded"));
      }
    });
    await withService(
      "dependencies",
      { domains: ["api.github.com"], githubPolicy: github },
      async (socket) => {
        const listener = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
        const port = listener.port;
        listener.stop(true);
        const bridge = spawn(
          join(runtime, "run"),
          ["run", join(runtime, "raw-gateway-bridge.ts"), socket, String(port)],
          {
            stdio: ["ignore", "pipe", "inherit"],
          },
        );
        const bridgeExited = new Promise((done) => bridge.once("exit", done));
        try {
          const ready = await Promise.race([
            new Promise<string>((done) =>
              bridge.stdout.once("data", (chunk) => done(String(chunk))),
            ),
            Bun.sleep(5000).then(() => "timeout"),
          ]);
          assert.equal(ready, "ready\n", "bridge did not become ready");
          for (const [route, status, expected] of [
            ["repos/example/public", 0, "example/public"],
            ["repos/other/private", 1, "operation rejected"],
            ["repos/example/public/actions/secrets", 1, "operation rejected"],
          ] as const) {
            const child = Bun.spawn(
              [
                join(runtime, "run"),
                "run",
                join(runtime, "raw-github-client.ts"),
                "gh",
                "api",
                route,
                "--jq",
                ".full_name",
              ],
              {
                env: { ...process.env, HTTP_PROXY: `http://127.0.0.1:${port}` },
                timeout: 5000,
                stdout: "pipe",
                stderr: "pipe",
              },
            );
            const [stdout, stderr] = await Promise.all([
              new Response(child.stdout).text(),
              new Response(child.stderr).text(),
            ]);
            assert.equal(await child.exited, status, stderr);
            assert((stdout + stderr).includes(expected));
          }
        } finally {
          bridge.kill();
          await bridgeExited;
        }
      },
    );
  },

  async "bridge-startup"() {
    const [fixture] = args as [string];
    const startup = bridgeStartup("dependencies", 8124);
    const tool = (command: string) => realpathSync(Bun.which(command)!);
    const bash = tool("bash");
    const bun = tool("bun");
    const utils = dirname(tool("dirname"));
    await withService("dependencies", { domains: [] }, async (socket) => {
      const temporary = dirname(dirname(socket));
      for (const [mode, expected, reason] of [
        ["slow", 0, ""],
        ["failed", 1, "bridge exited with status 17"],
        ["stalled", 1, "no readiness within 30s"],
        ["closed", 1, "bridge exited with status 143"],
        ["invalid", 1, "unexpected readiness line"],
      ] as const) {
        const behavior = {
          slow: "await Bun.sleep(12000);\n",
          failed: 'console.error("bridge stderr marker"); process.exit(17);\n',
          stalled: "await Bun.sleep(60000);\n",
          closed: "closeSync(1); await Bun.sleep(20000);\n",
          invalid: 'console.log("unexpected"); await Bun.sleep(20000);\n',
        }[mode];
        const wrapper = join(fixture, `${mode}.ts`);
        writeFileSync(
          wrapper,
          'import { closeSync } from "node:fs";\n' +
            behavior +
            'await import("/gateway-source.ts");\n',
        );
        const script = join(fixture, `${mode}.sh`);
        writeFileSync(
          script,
          "set -eu\n" +
            startup +
            `bun -e 'const response = await fetch("http://127.0.0.1:8124/forbidden", { signal: AbortSignal.timeout(2000) });
if (response.status !== 403 || (await response.text()) !== "") process.exit(1);
console.log("BRIDGE_COMMAND_STARTED");'
`,
        );
        const source = join(runtime);
        const result = Bun.spawn(
          [
            "bwrap",
            "--unshare-all",
            "--die-with-parent",
            "--new-session",
            "--ro-bind",
            "/nix/store",
            "/nix/store",
            "--proc",
            "/proc",
            "--dev",
            "/dev",
            "--tmpfs",
            "/tmp",
            "--ro-bind",
            temporary,
            "/gateway",
            "--ro-bind",
            join(source, "raw-gateway-bridge.ts"),
            "/gateway-source.ts",
            "--ro-bind",
            join(source, "run"),
            "/nix/codex-isolation/lib/bun/run",
            "--ro-bind",
            join(source, "bunfig.toml"),
            "/nix/codex-isolation/lib/bun/bunfig.toml",
            "--ro-bind",
            join(source, "tsconfig.json"),
            "/nix/codex-isolation/lib/bun/tsconfig.json",
            "--ro-bind",
            wrapper,
            "/nix/codex-isolation/lib/bun/raw-gateway-bridge.ts",
            "--ro-bind",
            script,
            "/startup.sh",
            "--symlink",
            bash,
            "/bin/bash",
            "--clearenv",
            "--setenv",
            "PATH",
            `${dirname(bash)}:${dirname(bun)}:${utils}`,
            bash,
            "/startup.sh",
          ],
          { stdout: "pipe", stderr: "pipe", timeout: 45000 },
        );
        const [stdout, stderr] = await Promise.all([
          new Response(result.stdout).text(),
          new Response(result.stderr).text(),
        ]);
        const status = await result.exited;
        assert.equal(status, expected, JSON.stringify({ mode, status, stdout, stderr }));
        if (expected === 0) assert.equal(stdout.trim(), "BRIDGE_COMMAND_STARTED", stdout);
        else {
          assert(stderr.includes(`gateway bridge did not start: ${reason}`), `${mode}: ${stderr}`);
          if (mode === "failed") assert(stderr.includes("bridge stderr marker"), stderr);
          assert(!stdout.includes("BRIDGE_COMMAND_STARTED"), mode);
        }
        console.log(`${mode}: exit=${status}`);
      }
    });
  },

  async "topic-push"() {
    const [temporary, mode] = args as [string, string];
    // os.homedir() は起動時の HOME を保持するので、設定を整えた環境で自分を起動し直す。
    if (process.env.RAW_CASE_CHILD !== "1") {
      const env: Record<string, string | undefined> = { ...process.env, RAW_CASE_CHILD: "1" };
      delete env.GH_CONFIG_DIR;
      delete env.XDG_CONFIG_HOME;
      env.HOME = join(temporary, "home");
      let config = join(temporary, "home/.config/gh");
      if (mode === "gh") {
        config = join(temporary, "selected-gh");
        env.GH_CONFIG_DIR = config;
        env.XDG_CONFIG_HOME = join(temporary, "unused-xdg");
      } else if (mode === "xdg") {
        config = join(temporary, "selected-xdg/gh");
        env.XDG_CONFIG_HOME = join(temporary, "selected-xdg");
      }
      mkdirSync(config, { recursive: true });
      writeFileSync(join(config, "marker"), "");
      env.GH_TOKEN = env.GITHUB_TOKEN = "dummy-not-forwarded";
      const child = Bun.spawnSync(process.argv.slice(0, 2).concat(name!, ...args), {
        env,
        stdio: ["inherit", "inherit", "inherit"],
      });
      process.exit(child.exitCode ?? 1);
    }
    const repo = join(temporary, "repo");
    mkdirSync(repo);
    const git = (...a: string[]) => execFileSync("git", ["-C", repo, ...a]);
    git("init", "-q");
    git("config", "user.name", "Fixture");
    git("config", "user.email", "fixture@example.invalid");
    git("commit", "--allow-empty", "-qm", "test: baseline");
    const baseline = String(git("rev-parse", "HEAD")).trim();
    const pack = execFileSync("git", ["-C", repo, "pack-objects", "--stdout", "--revs"], {
      input: baseline + "\n",
    });
    git("checkout", "-qb", "task");
    writeFileSync(join(repo, "public.txt"), "normal change\n");
    git("add", "public.txt");
    git("commit", "-qm", "test: public change");
    const published = join(temporary, "published");
    const pushHelper = `#!/bin/sh\nset -eu\ntest "$(git branch --show-current)" = task\ntest -z "\${DUMMY_HOST_SECRET+x}"\ntest -z "\${GH_TOKEN+x}\${GITHUB_TOKEN+x}"\ntest -f "$GH_CONFIG_DIR/marker"\nprintf published >> ${published}\n`;
    const read = () => {
      try {
        return readFileSync(published, "utf8");
      } catch {
        return undefined;
      }
    };
    await withGatewayScope(async (start) => {
      const directory = await start("github", {
        githubPolicy: policy("dummy CI review", baseline),
        githubSeed: { pack, pushHelper },
      });
      const socket = join(directory, "service.sock");
      const push = async (head?: string) => {
        const payload = {
          head: head ?? String(git("rev-parse", "HEAD")).trim(),
          bundle: Buffer.from(git("bundle", "create", "-", "HEAD", "^" + baseline)).toString(
            "base64",
          ),
        };
        return (await send(socket, "POST", "/topic-push", JSON.stringify(payload))).status;
      };
      assert.equal(await push(baseline), 403);
      assert.equal(read(), undefined);
      assert.equal(await push(), 200);
      assert.equal(read(), "published");
      mkdirSync(join(repo, ".github/workflows"), { recursive: true });
      writeFileSync(join(repo, ".github/workflows/leak.yml"), "dummy secret-using workflow\n");
      git("add", ".github");
      git("commit", "-qm", "test: unreviewed automation");
      assert.equal(await push(), 403);
      assert.equal(read(), "published");
    });
  },

  async "pr-writes"() {
    const good = {
      title: "feat: isolated change",
      body: "Dummy public body",
      head: "task",
      base: "main",
      draft: true,
    };
    await withService("github", { githubPolicy: policy("dummy CI review") }, async (socket) => {
      const post = async (payload: unknown) =>
        (await send(socket, "POST", "/repos/example/public/pulls", JSON.stringify(payload))).status;
      for (const [payload, expected] of [
        [good, 200],
        [{ ...good, head: "other" }, 403],
        [{ ...good, base: "release" }, 403],
        [{ ...good, maintainer_can_modify: true }, 403],
        [{ ...good, state: "closed" }, 403],
      ] as const)
        assert.equal(await post(payload), expected);
      const github = { path: ".github", type: "tree", mode: "040000", sha: "c".repeat(40) };
      const trees: unknown[] = [
        { tree: [github] },
        { tree: [], truncated: true },
        {},
        [],
        ...[null, [], {}, { path: 7 }].map((entry) => ({ tree: [github, entry] })),
      ];
      for (const tree of trees) {
        writeFileSync(join(homedir(), "tree.json"), JSON.stringify(tree));
        const ok = JSON.stringify(tree) === JSON.stringify({ tree: [github] });
        assert.equal(await post(good), ok ? 200 : 502, JSON.stringify(tree));
      }
    });
  },

  async "fragmented-body"() {
    const payload = {
      title: "fix: fragmented body",
      body: "public fixture ".repeat(3000),
      head: "task",
      base: "main",
    };
    const body = Buffer.from(JSON.stringify(payload));
    await withService("github", { githubPolicy: policy("public fixture") }, async (socket) => {
      const text = await new Promise<string>((done, fail) => {
        const client = connect(socket);
        const chunks: Buffer[] = [];
        client.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
        client.on("close", () => done(Buffer.concat(chunks).toString()));
        client.on("error", fail);
        client.write(
          `POST /repos/example/public/pulls HTTP/1.0\r\nHost: api.github.com\r\nContent-Length: ${body.length}\r\n\r\n`,
        );
        (async () => {
          for (let offset = 0; offset < body.length; offset += 4096) {
            client.write(body.subarray(offset, offset + 4096));
            await Bun.sleep(1);
          }
        })();
        setTimeout(() => fail(new Error("timeout")), 30000).unref();
      });
      assert(text.startsWith("HTTP/1.") && text.split(" ")[1] === "200", text.slice(0, 80));
      assert.deepEqual(JSON.parse(text.split("\r\n\r\n").slice(1).join("\r\n\r\n")), { number: 7 });
    });
    assert.deepEqual(JSON.parse(readFileSync(join(homedir(), "received.json"), "utf8")), payload);
  },

  async "typed-fields"() {
    const [tmp] = args as [string];
    const requests: [string, unknown][] = [];
    const upstream = http.createServer(async (request, response) => {
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(chunk as Buffer);
      requests.push([request.url!, JSON.parse(Buffer.concat(chunks).toString())]);
      response.writeHead(200, { "content-length": "2" }).end("{}");
    });
    await new Promise<void>((done) => upstream.listen(0, "127.0.0.1", done));
    try {
      const env = {
        ...process.env,
        HTTP_PROXY: `http://127.0.0.1:${(upstream.address() as { port: number }).port}`,
      };
      const text = "first line\n日本語 and `literal` $value\n";
      const path = join(tmp, "body.txt");
      writeFileSync(path, text);
      for (const [flag, value, expected] of [
        ["-F", "@-", text],
        ["--field", "@" + path, text],
        ["-f", "@-", "@-"],
      ]) {
        const result = spawn(
          join(runtime, "run"),
          [
            "run",
            join(runtime, "raw-github-client.ts"),
            "gh",
            "api",
            "repos/example/public/pulls",
            flag!,
            "body=" + value,
          ],
          { env, stdio: ["pipe", "ignore", "pipe"] },
        );
        let stderr = "";
        result.stderr.on("data", (chunk) => (stderr += chunk));
        result.stdin.end(text);
        const status = await new Promise((done) => result.once("exit", done));
        assert.equal(status, 0, stderr);
        assert.deepEqual(requests.at(-1), [
          "http://api.github.com/repos/example/public/pulls",
          { body: expected },
        ]);
      }
      assert.equal(requests.length, 3);
    } finally {
      upstream.close();
    }
  },
};

const run = cases[name ?? ""];
if (!run) throw new Error(`unknown case: ${name}`);
await run();
process.exit(0);
