/**
 * The outreach clock — one run, at most one opener (hogwarts#613).
 *
 *   tsx scripts/funnel/clock.ts            decide, and do it
 *   tsx scripts/funnel/clock.ts --dry      decide, print, write and send nothing
 *
 * launchd runs it every 3 minutes through clock.sh. What to do is decided in
 * src/lib/funnel/clock.ts; the send itself is `tick --rolling --limit=1`, so
 * the recipients, the text hashes and the line's gate stay in one place.
 *
 * Settings: kun's /api/machine/loops/outreach/config (the app's loop card).
 * The last good copy is used when kun cannot be reached; with no copy at all
 * nothing sends.
 *
 * Every digestEvery schools: pause, then digest + learned.md + the next funnel
 * version, then the next cohort. A version records the texts and what they
 * did. It never writes new words to a school: a new text is a variant a person
 * activates, and the policy goes stale until it is approved.
 */
import { execFileSync, spawnSync } from "node:child_process"
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"

import {
  lastLineSend,
  lineStep,
  localStep,
  nextVersion,
  parseClockConfig,
  settledAt,
  type ClockConfig,
  type ClockStep,
  type FunnelVersion,
} from "@/lib/funnel/clock"
import { checkPolicy, COHORT_ID, cohortInfo, nextCohortAction, resumeCohort, sentCount } from "@/lib/funnel/cohort"
import { countSentToday } from "@/lib/funnel/send-gate"

import { writeCohortDigest } from "./cohort-digest"
import { DECK_URL, flag, loadEnv } from "./lib"
import { postCard } from "./notify"
import { getLine, getReceipts, salesLineUrl } from "./send"
import {
  loadAllLedgers,
  loadLedger,
  loadPolicy,
  loadProposal,
  loadProposals,
  loadVariants,
  renderEnv,
  saveProposal,
  STATE_DIR,
} from "./store"

loadEnv()

const DRY = flag("dry")
const TZ = "Africa/Khartoum"
const DATA = join(process.cwd(), "scripts/crm/.data")
const VERSIONS_DIR = join(DATA, "learn/versions")
const CONFIG_COPY = join(STATE_DIR, "clock-config.json")
// What the app, the docs and a person read: no names, no numbers.
const STATUS = join(process.env.HOME ?? "", ".claude/state/sales/hogwarts/clock.json")
/** Runs in a row that tried to send and could not: the job goes red, not silent. */
const MAX_FAILS = 3

interface Status {
  at: string
  do: string
  why: string
  needsPerson: boolean
  cohort: string | null
  sentToday: number
  version: number
  ready: number | null
  lowStock: boolean
  fails: number
}

const readJson = <T>(f: string): T | null => {
  try {
    return JSON.parse(readFileSync(f, "utf8")) as T
  } catch {
    return null
  }
}

function machineToken(): string {
  const env = (process.env.KUN_MACHINE_TOKEN ?? "").trim()
  if (env) return env
  const login = process.env.KUN_LOGIN || "abdout"
  try {
    return execFileSync(
      "/usr/bin/security",
      ["find-generic-password", "-s", "org.databayt.kun.machine", "-a", `${login}/KUN_MACHINE_TOKEN`, "-w"],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }
    ).trim()
  } catch {
    return ""
  }
}

async function readConfig(): Promise<ClockConfig | null> {
  try {
    const res = await fetch(`${process.env.KUN_API || "https://kun.databayt.org"}/api/machine/loops/outreach/config`, {
      headers: { authorization: `Bearer ${machineToken()}` },
      signal: AbortSignal.timeout(20_000),
    })
    if (!res.ok) throw new Error(`http ${res.status}`)
    const doc: unknown = await res.json()
    const c = parseClockConfig(doc)
    if (!c) throw new Error("unexpected shape")
    if (!DRY) {
      mkdirSync(STATE_DIR, { recursive: true })
      writeFileSync(CONFIG_COPY, JSON.stringify(doc))
    }
    return c
  } catch (e) {
    console.log(`  settings: ${e instanceof Error ? e.message : e}; using the last copy`)
    return parseClockConfig(readJson(CONFIG_COPY))
  }
}

async function lineLinked(): Promise<boolean> {
  const res = await fetch(`${salesLineUrl()}/api/sales/line/pair`, {
    headers: { "x-sales-key": (process.env.SALES_LINE_SECRET ?? "").trim() },
    signal: AbortSignal.timeout(25_000),
  })
  return res.ok && ((await res.json()) as { state?: string }).state === "open"
}

function latestVersion(): FunnelVersion | null {
  if (!existsSync(VERSIONS_DIR)) return null
  const all = readdirSync(VERSIONS_DIR)
    .filter((f) => /^v\d+\.json$/.test(f))
    .map((f) => readJson<FunnelVersion>(join(VERSIONS_DIR, f)))
    .filter((v): v is FunnelVersion => !!v)
    .sort((a, b) => a.version - b.version)
  return all.at(-1) ?? null
}

/** The pause is over: digest, learned.md, the next version, and only then let the next cohort draw. */
async function closeCohort(cohort: string) {
  const p = loadProposal(cohort)
  if (!p) throw new Error(`no proposal for ${cohort}`)
  const { digest, path } = await writeCohortDigest(cohort)
  const now = new Date()
  const made = nextVersion(latestVersion(), cohort, p.variants, digest.changes, now)
  mkdirSync(VERSIONS_DIR, { recursive: true })
  if (made.length)
    appendFileSync(
      join(DATA, "learn/learned.md"),
      [
        `## ${cohort} → v${made.at(-1)!.version} (${now.toISOString().slice(0, 10)})`,
        `${digest.sent} sent · ${digest.delivered} delivered · ${digest.read} read · ${digest.replied} replied · ${digest.optedOut} opted out · ${digest.failed} skipped`,
        ...digest.changes.map((c) => `- ${c}`),
        "",
        "",
      ].join("\n")
    )
  for (const v of made) writeFileSync(join(VERSIONS_DIR, `v${v.version}.json`), JSON.stringify(v, null, 2) + "\n")
  saveProposal(resumeCohort(p, "clock", now))
  console.log(`  ${cohort} closed: ${path}, funnel v${latestVersion()?.version}`)
}

/** `tick --rolling` for one school. True when an opener left or a school was settled. */
function sendOne(cfg: ClockConfig): boolean {
  const settled = () =>
    loadAllLedgers()
      .filter((l) => COHORT_ID.test(l.wave))
      .reduce((n, l) => n + l.rows.length, 0)
  const before = settled()
  const r = spawnSync(
    process.execPath,
    [
      ...process.execArgv,
      "scripts/funnel/tick.ts",
      "--rolling",
      "--lane=whatsapp",
      "--transport=line",
      "--limit=1",
      `--cohort=${cfg.digestEvery}`,
      ...(DRY ? [] : ["--apply"]),
    ],
    { encoding: "utf8", timeout: 5 * 60_000 }
  )
  console.log(`${r.stdout ?? ""}${r.stderr ?? ""}`.trimEnd())
  return DRY ? r.status === 0 : settled() > before
}

async function main() {
  const now = new Date()
  const last = readJson<Status>(STATUS)
  const config = await readConfig()
  const infos = loadProposals()
    .filter((p) => COHORT_ID.test(p.wave))
    .map((p) => cohortInfo(p, loadLedger(p.wave).rows))
  const action = nextCohortAction(infos, checkPolicy(loadPolicy(), loadVariants(), renderEnv(DECK_URL)))
  const cohort = action.id ?? null
  const ledgers = loadAllLedgers()
  let sentToday = countSentToday(ledgers, "whatsapp", now, TZ)

  let step: ClockStep = localStep({
    now,
    tz: TZ,
    config,
    paused:
      existsSync(join(STATE_DIR, ".paused")) || (process.env.FUNNEL_SEND ?? "").toLowerCase() === "off",
    action,
    finishedAt: cohort ? settledAt(loadLedger(cohort).rows) : null,
    lastSend: lastLineSend(ledgers.flatMap((l) => l.rows)),
  })
  let tried = false
  let ok = true
  if (step.do === "digest") {
    if (!DRY) await closeCohort(step.cohort)
  } else if (step.do === "send" && config) {
    const line = (await getLine()) as Awaited<ReturnType<typeof getLine>> & { sentToday?: number }
    const linked = await lineLinked()
    const drawn = action.kind === "continue" && sentCount(loadLedger(action.id).rows) > 0
    step = lineStep({ now, config, line, linked, sentToday, receipts: drawn ? await getReceipts(cohort!) : [] })
    if (step.do === "send") {
      tried = true
      ok = sendOne(config)
      sentToday = countSentToday(loadAllLedgers(), "whatsapp", now, TZ)
    }
  }

  const metrics = readJson<{ line?: { steps?: { id: string; count: number }[] } }>(join(DATA, "sales-metrics.json"))
  const ready = metrics?.line?.steps?.find((s) => s.id === "ready")?.count ?? null
  const fails = tried ? (ok ? 0 : (last?.fails ?? 0) + 1) : (last?.fails ?? 0)
  const why =
    step.do === "wait" ? step.why : tried ? (ok ? "sent or settled one school" : "the send did not go out") : step.do
  const status: Status = {
    at: now.toISOString(),
    do: step.do,
    why,
    needsPerson: (step.do === "wait" && !!step.needsPerson) || fails >= MAX_FAILS,
    cohort,
    sentToday,
    version: latestVersion()?.version ?? 1,
    ready,
    lowStock: ready !== null && !!config && ready < config.stockFloor,
    fails,
  }
  console.log(`[${status.at}] ${DRY ? "(dry) " : ""}${step.do}: ${why} · ${cohort ?? "-"} · ${sentToday} today · ${fails} fail(s)`)
  if (DRY) return
  mkdirSync(dirname(STATUS), { recursive: true })
  writeFileSync(STATUS, JSON.stringify(status, null, 2) + "\n")
  // One card when a person becomes needed, not one every three minutes.
  if (status.needsPerson && !(last?.needsPerson && last.why === why))
    postCard(`Outreach is stopped and needs a person: ${why}`, "Outreach clock")
  if (fails >= MAX_FAILS) process.exitCode = 1
}

main().then(
  () => process.exit(process.exitCode ?? 0),
  (e) => {
    console.error(`clock: ${e instanceof Error ? e.message : e}`)
    process.exit(1)
  }
)
