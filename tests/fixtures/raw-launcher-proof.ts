// Supervisor for the raw launcher proof. It runs inside the raw namespace and relies on the
// static observer only for what Bun cannot do: flock, setsid, signal state and pidfds.
import assert from "node:assert/strict";
import {
  closeSync,
  existsSync,
  fstatSync,
  openSync,
  readFileSync,
  readdirSync,
  readlinkSync,
} from "node:fs";
import { machine, release } from "node:os";
import { dirname, join } from "node:path";

const [executable, observer] = process.argv.slice(2);
assert(executable && observer, "usage: raw-launcher-proof.ts <launcher> <observer>");
const here = dirname(import.meta.path);
const result = "/result";
const marker = join(result, "target.json");
const entry = [join(here, "entry"), join(here, "run"), join(here, "prepare.ts"), executable];
const decode = new TextDecoder();
// SigIgn is a bitmask where signal N is bit N-1; SIGTERM is 15.
const sigtermBit = 1n << 14n;

const identity = (fd: number) => {
  const { dev, ino } = fstatSync(fd);
  return [dev, ino];
};
const status = (pid: number | string) => readFileSync(`/proc/${pid}/status`, "utf8");
const field = (text: string, name: string) =>
  text
    .split("\n")
    .find((line) => line.startsWith(`${name}:`))!
    .split(/\s+/)
    .slice(1);
// /proc/<pid>/stat: the comm field may contain spaces, so split after its closing paren.
const session = (pid: number | string) =>
  Number(readFileSync(`/proc/${pid}/stat`, "utf8").split(") ")[1]!.split(" ")[3]);

async function detachedDescendant(launcher: Bun.Subprocess) {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline && launcher.exitCode === null && !launcher.signalCode) {
    if (existsSync(join(result, "ready")))
      for (const name of readdirSync("/proc").filter((n) => /^\d+$/.test(n))) {
        try {
          const argv = decode.decode(readFileSync(`/proc/${name}/cmdline`)).split("\0");
          if (argv[0] === observer && argv[1] === "descendant") {
            const pid = Number(name);
            assert.equal(session(pid), pid);
            assert.notEqual(session(launcher.pid), pid);
            return { pid, status: status(pid) };
          }
        } catch {
          continue;
        }
      }
    await Bun.sleep(10);
  }
  throw new Error(`detached preparation did not start: launcher exit=${launcher.exitCode}`);
}

// Python must be unavailable to this proof: the closure no longer carries it.
assert.throws(() => Bun.spawnSync(["python3", "--version"]), /ENOENT|not found/i);
assert.equal(Bun.which("python3"), null);

const namespace = readlinkSync("/proc/self/ns/pid");
const lockFd = openSync(join(result, "lock"), "wx");
// The lock belongs to this open file description; children inherit it as fd 3.
const inherited = (extra: object = {}) => ({
  stdio: ["inherit", "inherit", "inherit", lockFd] as ["inherit", "inherit", "inherit", number],
  env: { ...process.env, RAW_LAUNCHER_PROOF_ENV: "inherited" },
  ...extra,
});
// Bun.spawn stdio index 3 is the lock, so children see it as fd 3.
const lockFdInChild = "3";
try {
  const locked = Bun.spawnSync([observer, "lock", lockFdInChild], inherited());
  assert.equal(locked.exitCode, 0, "supervisor must hold the lock");

  const held = Bun.spawn([...entry, "hold", observer, lockFdInChild], inherited());
  const { pid: descendant, status: descendantStatus } = await detachedDescendant(held);
  assert.equal(readlinkSync(`/proc/${held.pid}/exe`), executable);
  assert(
    BigInt(`0x${field(descendantStatus, "SigIgn")[0]}`) & sigtermBit,
    "descendant must ignore SIGTERM",
  );
  const killed = Bun.spawnSync([observer, "kill-wait", String(held.pid), String(descendant)]);
  assert.equal(killed.exitCode, 0, decode.decode(killed.stderr));
  const elapsed = JSON.parse(decode.decode(killed.stdout)).elapsedMilliseconds as number;
  assert(elapsed <= 5_000);
  await held.exited;
  assert.equal(held.signalCode, "SIGKILL");
  assert.equal(readlinkSync("/proc/self/ns/pid"), namespace);
  assert(!existsSync(marker), "target started during killed preparation");

  // The observer ignores SIGUSR1 and blocks SIGUSR2 before it execs the launcher.
  const normal = Bun.spawn([observer, "inherit", ...entry, "normal", observer, lockFdInChild], {
    ...inherited(),
    // Bun allocates the pty; fd 0 and 1 become its slave, fd 3 stays the lock.
    stdio: [undefined, undefined, undefined, lockFd],
    terminal: { cols: 80, rows: 24, data() {} },
  } as never);
  const timeout = setTimeout(() => normal.kill("SIGKILL"), 15_000);
  const code = await normal.exited;
  clearTimeout(timeout);
  assert.equal(code, 37);
  const { tty } = JSON.parse(readFileSync(join(result, "inherited.json"), "utf8"));
  assert.deepEqual(JSON.parse(readFileSync(marker, "utf8")), {
    pid: normal.pid,
    argument: "quoted argument",
    environment: "inherited",
    tty,
    lock: identity(lockFd),
    lockHeld: true,
    signalIgnore: true,
    signalBlock: true,
  });

  const caps = readFileSync("/proc/self/status", "utf8")
    .split("\n")
    .filter((line) => line.startsWith("Cap"));
  assert(caps.length === 5 && caps.every((line) => BigInt(`0x${line.split(/\s+/)[1]}`) === 0n));
  console.log(
    JSON.stringify({
      kernel: release(),
      architecture: machine(),
      containment: field(descendantStatus, "NSpid").length > 1 ? "PID namespace" : "cgroup v2",
      detachedExitMilliseconds: elapsed,
      detachedIgnoresSigterm: true,
      targetAfterKill: false,
      normalTargetExit: 37,
      normalTargetPid: normal.pid,
      namespaceUnchanged: true,
      lockHeld: true,
      python3Unavailable: true,
      capabilities: caps,
    }),
  );
} finally {
  closeSync(lockFd);
}
