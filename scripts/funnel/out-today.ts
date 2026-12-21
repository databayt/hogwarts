/**
 * What goes out today — read-only (the Machine app's "Going out" report).
 *
 *   tsx scripts/funnel/out-today.ts --json    the report as one JSON object
 *   tsx scripts/funnel/out-today.ts           a short summary
 *
 * Reads the ledgers, the proposals, the checked list and the clocks' status
 * files, and the loop settings the way the clocks do (kun, else the last copy).
 * It sends nothing, writes nothing, and prints ids only: no name, address or phone.
 * The rules are the email clock's own (src/lib/funnel/email-clock.ts, out-today.ts).
 */
import { homedir } from "node:os"
import { join } from "node:path"

import { checkPolicy } from "@/lib/funnel/cohort"
import { EMAIL_TZ } from "@/lib/funnel/email-clock"
import { buildOutToday } from "@/lib/funnel/out-today"

const STATE = join(
  process.env.HOME ?? homedir(),
  ".claude/state/sales/hogwarts"
)

async function main() {
  // readConfig keeps a copy of the settings unless --dry is set: this report never writes.
  if (!process.argv.includes("--dry")) process.argv.push("--dry")
  const { DECK_URL, loadEnv } = await import("./lib")
  const { readConfig, readJson } = await import("./loop-config")
  const store = await import("./store")
  loadEnv()

  // readConfig narrates a failed fetch on stdout; keep stdout for the report.
  const log = console.log
  console.log = (...a: unknown[]) => console.error(...a)
  const [email, whatsapp] = await Promise.all([
    readConfig("email"),
    readConfig("whatsapp"),
  ])
  console.log = log

  const variants = store.loadVariants()
  const env = store.renderEnv(DECK_URL)
  let checked: Set<string>
  try {
    checked = store.loadChecked()
  } catch {
    checked = new Set()
  }
  const report = buildOutToday({
    now: new Date(),
    tz: EMAIL_TZ,
    ledgers: store.loadAllLedgers(),
    proposals: store.loadProposals(),
    variants,
    env,
    emailPolicy: checkPolicy(store.loadPolicy("email"), variants, env),
    checked,
    email: { config: email, status: readJson(join(STATE, "email-clock.json")) },
    whatsapp: { config: whatsapp, status: readJson(join(STATE, "clock.json")) },
  })

  if (process.argv.includes("--json")) {
    console.log(JSON.stringify(report))
    return
  }
  console.log(`Going out · ${report.day} (${report.tz})`)
  for (const l of report.lanes) {
    const queue = l.next.length ? `, next ${l.next.length}` : ""
    console.log(
      `  ${l.channel.padEnd(8)} ${l.on === null ? "settings unknown" : l.on ? "on" : "off"} · ${l.sentToday}/${l.cap} today${queue}${l.channel === "email" ? ` · ${l.ready} checked, no first email` : ""}`
    )
    if (l.status) console.log(`           ${l.status.do}: ${l.status.why}`)
  }
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(`out-today: ${e instanceof Error ? e.message : e}`)
    process.exit(1)
  }
)
