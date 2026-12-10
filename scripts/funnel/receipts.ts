/**
 * Delivery receipts from the WhatsApp sales line (hogwarts#597) — what happened
 * to each message after the line accepted it: delivered, read, failed. Stamped
 * on the wave ledger once per (kind, touch), so a re-run changes nothing.
 *
 *   pnpm crm:funnel-receipts            dry: print what would be stamped
 *   pnpm crm:funnel-receipts --apply    stamp ledger events (+ outreachStatus FAILED in Twenty)
 *   flags: --wave=<id> one wave only
 *
 * Open waves = every ledger with a line message still short of read/failed.
 * loop.sh runs this next to inbox. A line that is down is not an error: the
 * receipts wait for the next tick.
 */
import { needsReceipts, planReceipts } from "@/lib/funnel/send-gate"

import { twentyClient } from "../crm/twenty-rest"
import { argv, flag, loadEnv } from "./lib"
import { getReceipts, LineDown } from "./send"
import { addEvent, loadAllLedgers } from "./store"

loadEnv()
const APPLY = flag("apply")

async function main() {
  const only = argv("wave")
  const open = loadAllLedgers().filter(
    (l) => (!only || l.wave === only) && l.rows.some(needsReceipts)
  )
  if (!open.length) {
    console.log("receipts: no open line waves")
    return
  }
  const t = APPLY ? twentyClient() : null
  let stamped = 0
  let planned = 0
  for (const l of open) {
    let receipts
    try {
      receipts = await getReceipts(l.wave)
    } catch (e) {
      if (e instanceof LineDown) {
        console.log(`  ${l.wave}: line down (${e.message}) — next tick`)
        continue
      }
      throw e
    }
    const plan = planReceipts(l.rows, receipts)
    planned += plan.length
    for (const s of plan) {
      console.log(`  ${l.wave}  ${s.event.kind.padEnd(9)} touch ${s.event.touch}  ${s.companyId}`)
      if (!APPLY) continue
      if (addEvent(l.wave, s.companyId, s.event)) stamped++
      if (s.event.kind === "failed")
        await t!
          .rest("PATCH", `companies/${s.companyId}`, { outreachStatus: "FAILED" })
          .catch(() => {})
    }
  }
  console.log(
    `receipts: ${open.length} open wave(s) · ${planned} new event(s)${APPLY ? ` · stamped ${stamped}` : " (dry)"}`
  )
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e instanceof Error ? e.message : e)
    process.exit(1)
  }
)
