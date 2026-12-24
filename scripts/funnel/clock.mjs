#!/usr/bin/env node
// The outreach clock's launcher for macOS and Windows: what clock.sh --tick and --dry do, in Node.
//
//   node scripts/funnel/clock.mjs --tick        one run
//   node scripts/funnel/clock.mjs --dry         what it would do now; no lease, no push, and a pull only on Windows
//   node scripts/funnel/clock.mjs --install | --uninstall | --status     Windows only (schtasks)
//
// With SALES_SHARED=1 (two computers): lease, pull, email clock, push, release. A lease held by the
// other computer ends the run quietly. The WhatsApp clock never runs from Windows.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const TASK_NAME = "Kun outreach clock";
const LOCK_STALE_MS = 10 * 60_000;

// No shell, never throws: a path with a space stays one argument, and a test can read every command.
export function defaultRun(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: "utf8", windowsHide: true, maxBuffer: 16 * 1024 * 1024, ...opts });
  return { code: r.status ?? 1, out: `${r.stdout ?? ""}${r.stderr ?? ""}${r.error ? `${r.error.message}\n` : ""}` };
}

export function windowsWrapper({ node, script, repo, log }) {
  // These go inside quotes in a .cmd file: a quote, a percent sign or a line break would change the command.
  for (const v of [node, script, repo, log]) if (/["%\r\n]/.test(v)) throw new Error("clock install: a path holds a quote, a percent sign or a line break");
  return `@echo off\r\ncd /d "${repo}"\r\n"${node}" "${script}" --tick >> "${log}" 2>&1\r\n`;
}

// No /ru and no /rp: the current user, no stored password; /IT runs it only while that user is logged on.
export const schtasksCreateArgs = (wrapper) => ["/Create", "/TN", TASK_NAME, "/TR", `"${wrapper}"`, "/SC", "MINUTE", "/MO", "3", "/IT", "/RL", "LIMITED", "/F"];

function schedule(verb, { run, fsx, platform, home, repo, node, say }) {
  if (platform !== "win32") {
    say(`${verb} is for Windows. On the Mac, clock.sh arms launchd.`);
    return 64;
  }
  const dir = path.win32.join(home, ".claude", "state", "sales", "hogwarts");
  const wrapper = path.win32.join(dir, "outreach-clock.cmd");
  if (verb === "--status") {
    const r = run("schtasks", ["/Query", "/TN", TASK_NAME]);
    say(r.code === 0 ? `armed: ${TASK_NAME}` : "NOT armed");
    return 0;
  }
  if (verb === "--uninstall") {
    run("schtasks", ["/Delete", "/TN", TASK_NAME, "/F"]);
    fsx.rmSync(wrapper, { force: true });
    say("disarmed");
    return 0;
  }
  const logs = path.win32.join(home, ".claude", "logs");
  const content = windowsWrapper({ node, repo, script: path.win32.join(repo, "scripts", "funnel", "clock.mjs"), log: path.win32.join(logs, "outreach-clock-task.log") });
  fsx.mkdirSync(dir, { recursive: true });
  fsx.mkdirSync(logs, { recursive: true });
  fsx.writeFileSync(wrapper, content);
  const r = run("schtasks", schtasksCreateArgs(wrapper));
  say(r.code === 0 ? `armed: ${TASK_NAME} (every 3 min)` : `schtasks failed (${r.code}): ${r.out.trim()}`);
  return r.code === 0 ? 0 : 1;
}

/** The one .env value the launcher needs; the scripts it starts load the rest themselves. */
function fromDotEnv(fsx, repo, key) {
  try {
    const m = fsx.readFileSync(path.join(repo, ".env"), "utf8").match(new RegExp(`^${key}=(.*)$`, "m"));
    return m ? m[1].trim().replace(/^(["'])(.*)\1$/, "$2").trim() : "";
  } catch {
    return "";
  }
}

// A run is under 6 minutes: an older lock is a crash or a power cut. The same folder as clock.sh.
function takeLock(fsx, lock, now) {
  fsx.mkdirSync(path.dirname(lock), { recursive: true });
  try {
    fsx.mkdirSync(lock);
    return true;
  } catch {
    try {
      if (now - fsx.statSync(lock).mtimeMs <= LOCK_STALE_MS) return false;
      fsx.rmSync(lock, { recursive: true, force: true });
      fsx.mkdirSync(lock);
      return true;
    } catch {
      return false;
    }
  }
}

/** Replies are read every 25 minutes, as loop.sh does every 30. No readable stamp means they never were. */
function repliesDue(fsx, repo, now) {
  try {
    const last = Date.parse(JSON.parse(fsx.readFileSync(path.join(repo, "scripts/crm/.data/funnel-loop/inbox-imap.json"), "utf8")).last);
    return !(now - last < 25 * 60_000);
  } catch {
    return true;
  }
}

async function healthy(fetcher, url) {
  try {
    return (await fetcher(`${url}/healthz`, { signal: AbortSignal.timeout(10_000) })).status === 200;
  } catch {
    return false;
  }
}

const stamp = (d) => {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
};

export async function main(argv, deps = {}) {
  const {
    run = defaultRun,
    fsx = fs,
    fetcher = fetch,
    env = process.env,
    platform = process.platform,
    home = os.homedir(),
    repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", ".."),
    node = process.execPath,
    say = (s) => console.log(s),
    now = () => new Date(),
  } = deps;
  const verb = argv[0] ?? "--tick";
  if (["--install", "--uninstall", "--status"].includes(verb)) return schedule(verb, { run, fsx, platform, home, repo, node, say });
  if (verb !== "--tick" && verb !== "--dry") {
    say("usage: clock.mjs --tick|--dry|--install|--uninstall|--status");
    return 64;
  }
  const dry = verb === "--dry";
  const win = platform === "win32";
  const shared = (env.SALES_SHARED ?? fromDotEnv(fsx, repo, "SALES_SHARED")) === "1";
  const logFile = path.join(home, ".claude", "logs", `outreach-clock-${stamp(now()).slice(0, 10)}.log`);
  // A dry run is read by a person; a tick goes to the day's log.
  const log = (s) => {
    const line = s.trimEnd();
    if (!line) return;
    if (dry) return say(line);
    fsx.mkdirSync(path.dirname(logFile), { recursive: true });
    fsx.appendFileSync(logFile, `${line}\n`);
  };
  const note = (s) => log(`[${stamp(now())}] ${s}`);

  const lock = path.join(home, ".claude", ".outreach-clock.lock");
  if (!dry && !takeLock(fsx, lock, now().getTime())) return 0;
  try {
    // Without the lease and the claim, a second computer could write to a school twice.
    if (!dry && win && !shared) {
      note("this computer only runs with SALES_SHARED=1");
      return 1;
    }
    const keychain = () =>
      platform === "darwin" ? run("security", ["find-generic-password", "-s", "databayt-twenty", "-a", "hogwarts", "-w"]) : { code: 1, out: "" };
    const url = env.TWENTY_API_URL || fromDotEnv(fsx, repo, "TWENTY_API_URL") || "https://crm-api.databayt.org";
    const childEnv = { ...env, TWENTY_API_URL: url, HOME: env.HOME || home };
    if (!childEnv.TWENTY_API_KEY) {
      const k = keychain();
      if (k.code === 0 && k.out.trim()) childEnv.TWENTY_API_KEY = k.out.trim();
    }
    if (shared) childEnv.SALES_SHARED = "1";
    if (!(await healthy(fetcher, url))) {
      note("wait: the CRM does not answer");
      return 0;
    }
    // node + tsx directly, not pnpm exec: email-clock.ts spawns tick.ts with the same loader.
    const script = (file, args, timeout) => {
      const r = run(node, ["--import", "tsx", `scripts/funnel/${file}`, ...args], { cwd: repo, env: childEnv, timeout });
      log(r.out);
      return r.code;
    };
    const clocks = () => {
      // clock.sh passes nothing on a tick.
      const args = dry ? ["--dry"] : [];
      const wa = win ? 0 : script("clock.ts", args, 6 * 60_000);
      // Databayt's one email a day goes first; the school clock counts it. Its queue is on the Mac only.
      if (!win && shared) script("business-clock.ts", args, 3 * 60_000);
      const em = script("email-clock.ts", args, 8 * 60_000);
      return wa === 0 && em === 0 ? 0 : 1;
    };
    const sync = (v) => script("shared-sync.ts", [v], 2 * 60_000);
    if (dry && win && shared) {
      // A new laptop has no batches yet, and its dry run is compared with the Mac's. A pull only reads from kun.
      if (sync("pull") !== 0) {
        note("pull failed: this computer has no fresh copy of the batches");
        return 1;
      }
    }
    if (dry || !shared) return clocks();

    const took = sync("take");
    if (took === 3) {
      note("the other computer is running the outreach: nothing to do");
      return 0;
    }
    if (took !== 0) {
      note("no lease, so nothing is sent");
      return 1;
    }
    let code = 1;
    try {
      if (sync("pull") !== 0) {
        note("pull failed, so nothing is sent");
        return 1;
      }
      try {
        // On the Mac loop.sh reads the replies. Without this the email clock stops after two hours unread.
        if (win && repliesDue(fsx, repo, now().getTime())) script("inbox.ts", ["--mailbox=sales@databayt.org", "--apply"], 3 * 60_000);
        code = clocks();
      } finally {
        // Renew first: a long run may have outlived the lease, and a push needs it.
        if (sync("take") !== 0 || sync("push") !== 0) {
          note("push failed: it goes up at the next run");
          code = 1;
        }
      }
    } finally {
      sync("release");
    }
    return code;
  } finally {
    if (!dry) fsx.rmSync(lock, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (e) => {
      console.error(`clock: ${e instanceof Error ? e.message : e}`);
      process.exit(1);
    }
  );
}
