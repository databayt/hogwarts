/**
 * The email clock — one run, at most one email (hogwarts#613).
 *
 *   tsx scripts/funnel/email-clock.ts            decide, and do it
 *   tsx scripts/funnel/email-clock.ts --dry      decide, print, write and send nothing
 *   tsx scripts/funnel/email-clock.ts --dry --now=<ISO>   the same, as if it were that time
 *   tsx scripts/funnel/email-clock.ts --clear    a person looked at the brake: go on
 *
 * clock.sh runs it after the WhatsApp clock, every 3 minutes. The rules are in
 * src/lib/funnel/email-clock.ts. A follow-up that is due goes before a new
 * school. The sends are `tick --followups --lane=email` and `tick --wave=m<n>
 * --lane=email --limit=1`, so the approval hashes and the mail code stay in one
 * place. Only schools on the checked list (store.ts loadChecked) are drawn.
 * Touch 3 and later is only ever a draft for a person.
 */
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"

import { settledAt } from "@/lib/funnel/clock"
import {
  checkPolicy,
  cohortInfo,
  MAIL_COHORT_ID,
  nextCohortAction,
  resumeCohort,
  stampCohort,
} from "@/lib/funnel/cohort"
import { EMAIL_TZ, emailsToday, emailStep, type EmailStep } from "@/lib/funnel/email-clock"
import { isHeldBy, sendTimes } from "@/lib/funnel/email-queue"
import { buildProposal } from "@/lib/funnel/proposal"
import { chooseVariant, marketOf, variantStats, type LedgerRow } from "@/lib/funnel/waves"

import { writeCohortDigest } from "./cohort-digest"
import { drawWave } from "./draw"
import { kunApi } from "./kun-api"
import { argv, DECK_URL, flag, loadEnv } from "./lib"
import { readConfig, readJson } from "./loop-config"
import { postCard } from "./notify"
import { loadOverrides } from "./queue-store"
import {
  appendRows,
  loadAllLedgers,
  loadChecked,
  loadLedger,
  loadPolicy,
  loadProposal,
  loadProposals,
  loadVariants,
  readState,
  renderEnv,
  saveProposal,
  STATE_DIR,
  writeState,
} from "./store"

loadEnv()

const DRY = flag("dry")
const TZ = EMAIL_TZ
const STATUS = join(process.env.HOME ?? "", ".claude/state/sales/hogwarts/email-clock.json")

interface State {
  clearedAt: string | null
  /** A follow-up the mail server refused: the ledger does not keep it, so it is kept here. */
  sendError: string | null
  /** Runs in a row that tried and settled nothing. */
  fails: number
}

const allRows = () => loadAllLedgers().filter((l) => !l.wave.startsWith("e2e")).flatMap((l) => l.rows)

const inboxRead = (name: string): number | null => {
  const last = readState<{ last?: string }>(name, {}).last
  return last ? Date.parse(last) : null
}

function tick(args: string[]): { out: string; status: number | null } {
  const r = spawnSync(process.execPath, [...process.execArgv, "scripts/funnel/tick.ts", ...args, ...(DRY ? [] : ["--apply"])], {
    encoding: "utf8",
    timeout: 4 * 60_000,
  })
  const out = `${r.stdout ?? ""}${r.stderr ?? ""}`.trimEnd()
  console.log(out)
  return { out, status: r.status }
}

/** One due follow-up. `sent` when it left, `error` when the mail server said no. */
function followUp(now: Date): "sent" | "error" | "none" {
  const before = emailsToday(allRows(), now, TZ)
  // followups.ts counts every touch of the UTC day against --limit: room for exactly one.
  const day = now.toISOString().slice(0, 10)
  const touches = loadAllLedgers()
    .flatMap((l) => l.rows)
    .flatMap((r) => r.events)
    .filter((e) => e.kind === "touch" && e.at.startsWith(day)).length
  const { out } = tick(["--followups", "--lane=email", `--limit=${touches + 1}`])
  if (emailsToday(allRows(), now, TZ) > before) return "sent"
  return /^\s+✗ \[/m.test(out) ? "error" : "none"
}

async function draw(id: string, size: number): Promise<boolean> {
  const policy = loadPolicy("email")!
  const variants = loadVariants()
  const ledgers = loadAllLedgers().filter((l) => !l.wave.startsWith("e2e"))
  // A school a person holds is not drawn.
  const held = loadOverrides()
  const free = new Set([...loadChecked()].filter((c) => !isHeldBy(held, c, 1)))
  const { picked, fitOf } = await drawWave({ next: id, size, order: policy.order, laneOnly: "email", ledgers, only: free, commands: false })
  if (!picked.length) return false
  const stats = variantStats(ledgers)
  const p = stampCohort(
    buildProposal(
      id,
      picked.map((r) => ({
        companyId: r.id,
        lane: r.lane,
        segment: r.seg,
        variantId: chooseVariant(r.id, r.lane, variants, stats, r.lang, marketOf(r.seg)).id,
        score: fitOf(r.id),
      })),
      variants,
      renderEnv(DECK_URL),
      new Date(),
      policy.order
    ),
    policy
  )
  if (DRY) console.log(`  (dry: ${id} would be written, ${p.size} schools, ${p.variants.map((v) => v.id).join(", ")})`)
  else console.log(`  proposal → ${saveProposal(p)}`)
  return true
}

/** One opener of cohort `id`. True when an email left or a school was settled. */
function opener(id: string): boolean {
  const before = loadLedger(id).rows.length
  const { out } = tick([`--wave=${id}`, "--lane=email", "--segment=*", "--limit=1"])
  if (loadLedger(id).rows.length > before) return true
  if (DRY || !out.includes("nothing in the email lane")) return false
  // Its schools were moved on in the CRM: settle them, or the cohort never ends.
  const known = new Set(loadLedger(id).rows.map((r) => r.companyId))
  const at = new Date().toISOString()
  const gone = (loadProposal(id)?.rows ?? []).filter((r) => !known.has(r.companyId))
  appendRows(
    id,
    gone.map(
      (r): LedgerRow => ({
        companyId: r.companyId,
        name: "",
        lane: "email",
        seg: r.segment,
        to: "",
        variant: r.variantId,
        at,
        status: "failed",
        events: [{ at, kind: "note", note: "left the queue before its opener" }],
      })
    )
  )
  console.log(`  ${gone.length} school(s) of ${id} left the queue: skipped`)
  return gone.length > 0
}

async function main() {
  const state = readState<State>("email-clock", { clearedAt: null, sendError: null, fails: 0 })
  if (flag("clear")) {
    writeState("email-clock", { clearedAt: new Date().toISOString(), sendError: null, fails: 0 })
    console.log("the email brake is cleared: emails go on at the next run")
    return
  }
  if (argv("now") && !DRY) throw new Error("--now is for --dry only")
  const now = argv("now") ? new Date(argv("now")) : new Date()
  const config = await readConfig("email")
  const props = loadProposals().filter((p) => MAIL_COHORT_ID.test(p.wave))
  const action = nextCohortAction(
    props.map((p) => cohortInfo(p, loadLedger(p.wave).rows)),
    checkPolicy(loadPolicy("email"), loadVariants(), renderEnv(DECK_URL)),
    "email"
  )
  // The other brands' emails leave from the same domain: one day, one limit (hogwarts#688).
  const shared = process.env.SALES_SHARED === "1" ? await kunApi().listSends(new Date(now.getTime() - 48 * 3_600_000)) : null
  const others = !shared ? [] : shared.ok ? sendTimes(shared.data, "databayt") : null
  let step: EmailStep = emailStep({
    others,
    now,
    tz: TZ,
    config,
    paused: existsSync(join(STATE_DIR, ".paused")) || (process.env.FUNNEL_SEND ?? "").toLowerCase() === "off",
    inboxReadAt: DRY && argv("now") ? now.getTime() : inboxRead("inbox-imap"),
    action,
    finishedAt: action.id ? settledAt(loadLedger(action.id).rows) : null,
    rows: allRows(),
    clearedAt: state.clearedAt,
  })
  if (step.do !== "wait" && state.sendError)
    step = { do: "wait", why: `${state.sendError}: look before more go out`, needsPerson: true }

  let outOfStock = false
  let why = step.do === "wait" ? step.why : ""
  if (step.do === "digest") {
    if (!DRY) {
      const { path, digest } = await writeCohortDigest(step.cohort)
      saveProposal(resumeCohort(loadProposal(step.cohort)!, "clock"))
      const bounced = loadLedger(step.cohort).rows.filter((r) => r.events.some((e) => e.kind === "bounced")).length
      postCard(
        [
          `${digest.sent} sent · ${bounced} bounced · ${digest.replied} replied · ${digest.optedOut} opted out · ${digest.failed} skipped`,
          ...digest.changes.map((c) => `- ${c}`),
        ].join("\n"),
        `School emails ${step.cohort}`
      )
      why = `${step.cohort} closed, digest ${path}`
    } else why = `would close ${step.cohort}`
  } else if (step.do === "send" && config && action.kind !== "refuse") {
    // A reply to an older email may sit in the second mailbox: no follow-up until that was read too.
    const second = inboxRead("inbox")
    const bothRead = !process.env.FUNNEL_ALSO_READ || (second !== null && now.getTime() - second < 2 * 3_600_000)
    const f = bothRead ? followUp(now) : "none"
    if (f === "sent") why = "sent one follow-up"
    else if (f === "error") {
      state.sendError = "the mail server refused a follow-up"
      why = state.sendError
    } else if (action.kind === "draw" && !(await draw(action.id, config.digestEvery))) {
      why = "every checked school has its first email: check more and add them to email-checked.json"
      outOfStock = true
    } else if (DRY && action.kind === "draw") {
      why = `would send the first email of ${action.id}`
    } else {
      const ok = opener(action.id)
      state.fails = ok ? 0 : state.fails + 1
      why = ok ? "sent or settled one school" : "the send did not go out"
      if (state.fails >= 3) state.sendError = "three runs in a row sent nothing"
    }
  }
  const needsPerson = outOfStock || (step.do === "wait" && !!step.needsPerson) || !!state.sendError
  const sentToday = emailsToday(allRows(), now, TZ)
  console.log(`[${now.toISOString()}] ${DRY ? "(dry) " : ""}email ${step.do}: ${why} · ${action.id ?? "-"} · ${sentToday} today`)
  if (DRY) return
  writeState("email-clock", state)
  const last = readJson<{ why: string; needsPerson: boolean }>(STATUS)
  mkdirSync(dirname(STATUS), { recursive: true })
  writeFileSync(
    STATUS,
    JSON.stringify({ at: now.toISOString(), do: step.do, why, needsPerson, cohort: action.id ?? null, sentToday }, null, 2) + "\n"
  )
  if (needsPerson && !(last?.needsPerson && last.why === why))
    postCard(`School emails are stopped and need a person: ${why}.${outOfStock ? "" : " After looking: bash scripts/funnel/clock.sh --clear-email"}`, "Email clock")
}

main().then(
  () => process.exit(process.exitCode ?? 0),
  (e) => {
    console.error(`email clock: ${e instanceof Error ? e.message : e}`)
    process.exit(1)
  }
)
