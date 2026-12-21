/**
 * One card when a lead has waited over one working hour (hogwarts#662).
 * Reads the door ledger through the live site; says the door and the CRM id only.
 *
 *   node --import tsx scripts/funnel/door-alert.ts            dry: says what it would post
 *   node --import tsx scripts/funnel/door-alert.ts --apply    posts, and remembers each lead
 */
import { dueAlerts, type OpenLead } from "@/lib/doors/pure"

import { flag, loadEnv } from "./lib"
import { postCard } from "./notify"
import { salesLineUrl } from "./send"
import { readState, writeState } from "./store"

loadEnv()

async function main() {
  const res = await fetch(`${salesLineUrl()}/api/sales/doors?weeks=1`, {
    headers: { "x-sales-key": (process.env.SALES_LINE_SECRET ?? "").trim() },
    signal: AbortSignal.timeout(20_000),
  })
  // A site without the route answers 404, or 200 with a page. Nothing to say, nothing broken.
  if (
    res.status === 404 ||
    !(res.headers.get("content-type") ?? "").includes("json")
  )
    return console.log("door alert: not live yet")
  if (!res.ok) throw new Error(`the door ledger answered ${res.status}`)
  const report = (await res.json()) as { ready: boolean; open: OpenLead[] }
  if (!report.ready) return console.log("door alert: no ledger yet")

  const { told } = readState<{ told: string[] }>("door-alert", { told: [] })
  const due = dueAlerts(report.open, told, new Date())
  console.log(`door alert: ${report.open.length} waiting, ${due.length} new`)
  if (!due.length || !flag("apply")) return
  const lines = due.map(
    (l) =>
      `- ${l.door} · ${Math.floor(l.ageMinutes / 60)} h · ${l.companyId ? `CRM ${l.companyId}` : `lead ${l.id}`}`
  )
  // Remembered only once the card is out, so a failed post is tried again.
  if (postCard(lines.join("\n"), `${due.length} waiting for an answer`)) {
    const open = new Set(report.open.map((l) => l.id))
    writeState("door-alert", {
      told: [...told.filter((id) => open.has(id)), ...due.map((l) => l.id)],
    })
  }
}

main().catch((e) => {
  console.error(`door alert: ${e instanceof Error ? e.message : "failed"}`)
  process.exit(1)
})
