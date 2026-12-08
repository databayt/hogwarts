/**
 * Today — who needs a PERSON now. Ids only; names stay in Twenty.
 *
 *   pnpm crm:funnel-today     → ~/.claude/state/sales/today.json
 *
 *   reply    a school answered a wave message and nobody has moved it on
 *   draft    touch 3+ is written for a person — never auto-sent (the file is
 *            scripts/crm/.data/drafts/<wave>/<companyId>-t<n>.md)
 *   stall    reached, silent past the stall clock (from sales-metrics.json)
 *   warm     past CONTACTED in Twenty but in NO wave ledger — warm schools are
 *            worked by people, never messaged by the loop
 *   payment  an instalment (scripts/crm/.data/instalments.json) late or due within
 *            7 days and unpaid; late ranks above reply. No file = no rows.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

import { stopReason } from "@/lib/funnel/followup"
import { nextStepLine } from "@/lib/funnel/line"
import { instalmentsDue } from "@/lib/funnel/metrics"

import { twentyClient } from "../crm/twenty-rest"
import { loadEnv, TEST_COMPANIES } from "./lib"
import { loadAllLedgers, loadInstalments } from "./store"

loadEnv()

interface Company {
  id: string
  stage?: string | null
  nextActionAt?: string | null
}
const WARM_PLUS = ["WARM", "DISCOVERY", "DEMO", "TRIAL", "PILOT", "PAID"]

interface Row {
  kind: "reply" | "draft" | "stall" | "payment" | "warm"
  companyId: string
  stage: string
  why_en: string
  why_ar: string
  priority: number
}

async function main() {
  const ledgers = loadAllLedgers()
  const inLedger = new Set(ledgers.flatMap((l) => l.rows.map((r) => r.companyId)))
  const real = ledgers.filter((l) => !l.wave.startsWith("e2e"))
  const all = (
    (await twentyClient().all("companies")) as unknown as Company[]
  ).filter((c) => !TEST_COMPANIES.has(c.id))
  const stageOf = new Map(all.map((c) => [c.id, (c.stage ?? "").toUpperCase()]))
  const rows: Row[] = []
  const seen = new Set<string>()
  const push = (r: Row) => {
    if (seen.has(`${r.kind}:${r.companyId}`)) return
    seen.add(`${r.kind}:${r.companyId}`)
    rows.push(r)
  }

  // Money first: a late instalment outranks a reply (priority 0 < 1).
  for (const d of instalmentsDue(loadInstalments(), new Date().toISOString())) {
    const amt = `${d.amount.toLocaleString("en-US")} ${d.currency}`
    push({
      kind: "payment",
      companyId: d.companyId,
      stage: d.late ? "late" : "due",
      why_en: d.late
        ? `Instalment of ${amt} was due ${d.due} — collect it`
        : `Instalment of ${amt} is due ${d.due}`,
      why_ar: d.late
        ? `دفعة ${amt} استُحقت في ${d.due} — حصّلوها`
        : `دفعة ${amt} تستحق في ${d.due}`,
      priority: d.late ? 0 : 2,
    })
  }

  for (const l of real)
    for (const r of l.rows) {
      const ev = r.events.map((e) => e.kind)
      const st = stageOf.get(r.companyId) ?? ""
      if (ev.includes("replied") && !ev.includes("opted_out") && (st === "WARM" || st === "CONTACTED" || st === ""))
        push({
          kind: "reply",
          companyId: r.companyId,
          stage: "replied",
          why_en: "Replied to the opener — answer it and move the stage",
          why_ar: "ردّت على الرسالة الأولى — أجيبوها وحدّثوا المرحلة",
          priority: 1,
        })
    }

  // Drafts waiting for a person: written, not yet sent, the school silent.
  for (const l of real)
    for (const r of l.rows) {
      if (stopReason(r)) continue
      const drafts = r.events.filter((e) => e.kind === "draft").map((e) => e.touch ?? 0)
      if (!drafts.length) continue
      const n = Math.max(...drafts)
      const sent = r.events.some(
        (e) => (e.kind === "touch" || e.kind === "sent") && (e.touch ?? 1) >= n
      )
      if (sent) continue
      push({
        kind: "draft",
        companyId: r.companyId,
        stage: `touch ${n}`,
        why_en: `Touch ${n} is drafted for you (${l.wave}) — edit, send, then log it`,
        why_ar: `التواصل رقم ${n} مكتوب لكم (${l.wave}) — عدّلوه وأرسلوه ثم سجّلوه`,
        priority: 2,
      })
    }

  const metricsFile = join(process.cwd(), "scripts/crm/.data/sales-metrics.json")
  if (existsSync(metricsFile)) {
    const m = JSON.parse(readFileSync(metricsFile, "utf8")) as {
      stall: { companyId: string; stage: string; daysSinceTouch: number }[]
    }
    for (const s of m.stall)
      push({
        kind: "stall",
        companyId: s.companyId,
        stage: s.stage,
        why_en: `Silent ${s.daysSinceTouch} days since the last touch`,
        why_ar: `صامتة منذ ${s.daysSinceTouch} أيام على آخر تواصل`,
        priority: 3,
      })
  } else console.warn("  ! no sales-metrics.json — run crm:funnel-metrics for stalls")

  for (const c of all) {
    const st = (c.stage ?? "").toUpperCase()
    if (!WARM_PLUS.includes(st) || inLedger.has(c.id)) continue
    const step = nextStepLine(c.nextActionAt, new Date())
    push({
      kind: "warm",
      companyId: c.id,
      stage: st.toLowerCase(),
      why_en: step.en,
      why_ar: step.ar,
      priority: 2,
    })
  }

  rows.sort((a, b) => a.priority - b.priority)
  const dir = join(homedir(), ".claude/state/sales")
  mkdirSync(dir, { recursive: true })
  const file = join(dir, "today.json")
  writeFileSync(
    file,
    JSON.stringify({ asOf: new Date().toISOString(), rows }, null, 2) + "\n"
  )
  const by = rows.reduce<Record<string, number>>(
    (a, r) => ((a[r.kind] = (a[r.kind] ?? 0) + 1), a),
    {}
  )
  console.log(`today: ${rows.length} rows ${JSON.stringify(by)} → ${file}`)
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e instanceof Error ? e.message : e)
    process.exit(1)
  }
)
