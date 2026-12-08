/**
 * Sales metrics — where the funnel leaks, in numbers.
 *
 *   pnpm crm:funnel-metrics     → scripts/crm/.data/sales-metrics.json
 *
 * Reads the wave ledgers (reached / delivered / replied) and each school's
 * live Twenty stage (qualified … paid), hands plain records to the pure math in
 * src/lib/funnel/metrics.ts, writes ids and numbers only. Read-only against
 * Twenty; zero tokens; safe to run every 30 minutes (loop.sh does).
 * Schools people work (Twenty stage past CONTACTED, in no wave ledger) join as
 * `source: "worked"` records: they count at their stage gates, never in the
 * wave rates (#571). Money: collectedSAR = recorded payments only (#570) — see
 * `sumCollected`. Test waves (e2e-*) are excluded: they are plumbing checks, not sales.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import {
  computeMetrics,
  instalmentTotal,
  sumCollected,
  type SchoolRecord,
} from "@/lib/funnel/metrics"

import { touchTimes } from "@/lib/funnel/followup"
import { salesLine } from "@/lib/funnel/line"

import { twentyClient } from "../crm/twenty-rest"
import { GATES_FILE, loadEnv, TEST_COMPANIES } from "./lib"
import { buildQueue, type Company } from "./queue"
import {
  loadAllLedgers,
  loadHold,
  loadInstalments,
  loadPayments,
  loadProposals,
  loadVariants,
} from "./store"

loadEnv()

interface TwentyCompany {
  id: string
  stage?: string | null
  outreachStatus?: string | null
  studentCount?: number | null
  lastOutreachAt?: string | null
  sourceReference?: string | null
}
// Twenty has no quote/deal-amount field on companies (checked 2026-12-05), so a
// recorded quote = the school's instalments.json total; PILOT stays the fallback.
const WORKED_STAGES = ["WARM", "DISCOVERY", "DEMO", "TRIAL", "PILOT", "PAID"]

async function main() {
  const ledgers = loadAllLedgers().filter((l) => !l.wave.startsWith("e2e"))
  // One school, one record: its latest row wins (a school re-queued in a later
  // wave must not be counted twice).
  const latest = new Map<string, SchoolRecord & { at: string }>()
  let twenty = "ok"
  const byId = new Map<string, TwentyCompany>()
  try {
    const all = (await twentyClient().all("companies")) as unknown as TwentyCompany[]
    for (const c of all) if (!TEST_COMPANIES.has(c.id)) byId.set(c.id, c)
  } catch (e) {
    twenty = `unreachable: ${e instanceof Error ? e.message.split("\n")[0] : e}`
    console.warn(`  ! Twenty ${twenty} — stages beyond the ledger are unknown`)
  }
  for (const l of ledgers)
    for (const r of l.rows) {
      const c = byId.get(r.companyId)
      const rec = {
        companyId: r.companyId,
        lane: r.lane,
        seg: r.seg,
        variantId: r.variant,
        status: r.status,
        sentAt: r.at,
        at: r.at,
        events: r.events,
        stage: c?.stage ?? null,
        outreachStatus: c?.outreachStatus ?? null,
        studentCount: c?.studentCount ?? null,
        lastOutreachAt: c?.lastOutreachAt ?? null,
      }
      const prev = latest.get(r.companyId)
      if (!prev || prev.at <= r.at) latest.set(r.companyId, rec)
    }

  const instalments = loadInstalments()
  const quoteOf = new Map(
    instalments.map((s) => [s.companyId, instalmentTotal(s)] as const)
  )
  for (const rec of latest.values()) rec.quoteSAR = quoteOf.get(rec.companyId) || null

  // Worked deals: past CONTACTED in Twenty, in no wave ledger (e2e included —
  // those rows were plumbing, but the school is real).
  const inAnyLedger = new Set(
    loadAllLedgers().flatMap((l) => l.rows.map((r) => r.companyId))
  )
  let worked = 0
  for (const c of byId.values()) {
    const st = (c.stage ?? "").toUpperCase()
    if (!WORKED_STAGES.includes(st) || latest.has(c.id) || inAnyLedger.has(c.id))
      continue
    latest.set(c.id, {
      companyId: c.id,
      lane: "email",
      seg: "worked",
      variantId: "",
      status: "queued",
      sentAt: "",
      at: "",
      events: [],
      stage: c.stage ?? null,
      outreachStatus: c.outreachStatus ?? null,
      studentCount: c.studentCount ?? null,
      lastOutreachAt: c.lastOutreachAt ?? null,
      source: "worked",
      quoteSAR: quoteOf.get(c.id) || null,
    })
    worked++
  }

  const ledgerPaid = ledgers.flatMap((l) =>
    l.rows.flatMap((r) =>
      r.events
        .filter((e) => e.kind === "paid")
        .map((e) => ({
          companyId: r.companyId,
          amount: Number((e as { amount?: number }).amount),
        }))
    )
  )
  const collectedSAR = sumCollected({
    ledgerPaid,
    payments: loadPayments(),
    instalments,
  })

  const asOf = new Date().toISOString()
  const m = computeMetrics({
    asOf,
    variants: loadVariants().map((v) => ({
      id: v.id,
      lane: v.lane,
      active: v.active,
    })),
    schools: [...latest.values()],
    collectedSAR,
  })

  // The line the sales screen draws (src/lib/funnel/line.ts). Without Twenty there
  // is no line: a zero would read as "no schools".
  const ledgerRow = new Map(ledgers.flatMap((l) => l.rows.map((r) => [r.companyId, r] as const)))
  const line =
    twenty === "ok"
      ? salesLine({
          queue: buildQueue([...byId.values()] as Company[], loadHold()),
          proposed: loadProposals().flatMap((p) => p.rows.map((r) => r.companyId)),
          schools: [...byId.values()].map((c) => {
            const row = ledgerRow.get(c.id)
            const outreach = (c.outreachStatus ?? "").toUpperCase()
            const replied =
              outreach === "REPLIED" || !!row?.events.some((e) => e.kind === "replied")
            return {
              companyId: c.id,
              stage: (c.stage ?? "").toUpperCase(),
              messaged: outreach === "SENT" || replied || (!!row && row.status !== "failed" && touchTimes(row).has(1)),
              replied,
              chat: (c.sourceReference ?? "").startsWith("inbound:"),
            }
          }),
        })
      : null

  const gatesPath = join(process.cwd(), GATES_FILE)
  const gatesAsOf = existsSync(gatesPath)
    ? (JSON.parse(readFileSync(gatesPath, "utf8")).generatedAt ?? null)
    : null
  const out = {
    sources: {
      gatesAsOf,
      waves: ledgers.map((l) => ({ wave: l.wave, rows: l.rows.length })),
      twenty,
      workedDeals: worked,
      instalmentSchools: instalments.length,
    },
    ...m,
    line,
    notes: [
      "collectedSAR = recorded payments only (paid events with --amount, payments.json, instalments with paidAt; per school the largest of the three, never summed); 0 when none are recorded, never guessed. Pipeline uses labelled priors until 30 wave schools are reached.",
      "quoted = stage PILOT (priced at the school's instalments.json total when it has one); tenant = stage DEMO. worked = Twenty schools past CONTACTED outside any wave: counted at their gates, excluded from the reached/delivered/replied rates.",
    ],
  }
  const dir = join(process.cwd(), "scripts/crm/.data")
  mkdirSync(dir, { recursive: true })
  const file = join(dir, "sales-metrics.json")
  writeFileSync(file, JSON.stringify(out, null, 2) + "\n")

  console.log(
    `funnel: ${m.stages.map((s) => `${s.id} ${s.count}`).join(" · ")}`
  )
  if (line)
    console.log(
      `line: ${line.steps.map((s) => `${s.id} ${s.count}`).join(" · ")} · ~${line.math.perPaying} openers per paying school`
    )
  const top = m.bottlenecks[0]
  console.log(
    top
      ? `bottleneck: → ${top.stage} (${(top.conv.rate * 100).toFixed(0)}% of ${top.conv.n}, prior ${(top.prior * 100).toFixed(0)}%) — ${top.lever_en}`
      : "bottleneck: none measurable yet (nothing sent)"
  )
  console.log(
    `pipeline ${m.cash.pipelineSAR} SAR (${m.cash.probSource}) · quoted ${m.cash.quotedSAR} · collected ${m.cash.collectedSAR}`
  )
  console.log(`stalled ${m.stall.length} · → ${file}`)
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e instanceof Error ? e.message : e)
    process.exit(1)
  }
)
