/**
 * The wave draw — who gets the next ten. Shared by next-wave.ts (the plan) and
 * tick.ts --rolling (the cohort draw) so there is ONE place that decides the
 * recipients: a plan can never describe a draw the roll would not make.
 */
import { pickByOrder, type DrawOrder } from "@/lib/funnel/score"
import type { LedgerRow, WaveLedger } from "@/lib/funnel/waves"

import { twentyClient } from "../crm/twenty-rest"
import { fitScores, type FitCompany } from "./fit"
import { buildQueue, type QueueRow } from "./queue"
import { loadHold, loadProposals } from "./store"

export interface DrawResult {
  picked: QueueRow[]
  fitOf: (id: string) => number
}

/**
 * Draw `size` schools for wave id `next`. `ledgers` are the real waves whose
 * history sets the segment mix; a school waiting in ANOTHER proposal is never
 * drawn twice. `commands` prints the per-segment `tick --apply` hints
 * (next-wave only; a cohort sends by its proposal, not by segment).
 */
export async function drawWave(o: {
  next: string
  size: number
  order: DrawOrder
  laneOnly?: string
  ledgers: WaveLedger[]
  /** Draw from these company ids and no others (the email clock's checked list). */
  only?: ReadonlySet<string>
  commands?: boolean
  log?: (s: string) => void
}): Promise<DrawResult> {
  const { next, size, order: ORDER, laneOnly: LANE_ONLY, ledgers } = o
  const log = o.log ?? ((s: string) => console.log(s))
  const showCommands = o.commands ?? true

  // Smoothed reply rate per segment from every real wave.
  const rows: LedgerRow[] = ledgers.flatMap((l) => l.rows)
  const seg = new Map<string, { reached: number; replied: number }>()
  for (const r of rows) {
    if (r.status === "failed") continue
    // Drawn but never messaged is not a school that did not answer.
    if (
      r.status === "queued" &&
      !r.events.some((e) => e.kind === "sent" || e.kind === "touch")
    )
      continue
    const s = seg.get(r.seg) ?? { reached: 0, replied: 0 }
    if (!r.events.some((e) => e.kind === "bounced")) s.reached++
    if (r.events.some((e) => e.kind === "replied")) s.replied++
    seg.set(r.seg, s)
  }
  const score = (k: string) => {
    const s = seg.get(k) ?? { reached: 0, replied: 0 }
    return (s.replied + 1) / (s.reached + 2)
  }

  const t = twentyClient()
  // A school waiting in another wave is not drawn twice (a wave sent by hand
  // leaves the queue one school at a time).
  const elsewhere = new Set(
    loadProposals()
      .filter((p) => p.wave !== next && !p.superseded)
      .flatMap((p) => p.rows.map((r) => r.companyId))
  )
  const allCompanies = (await t.all("companies")) as unknown as FitCompany[]
  const hold = loadHold()
  const fit = fitScores(allCompanies, hold)
  const fitOf = (id: string) => fit.get(id)?.score ?? 0
  const queue = buildQueue(allCompanies, hold, o.only).filter(
    (r) => !elsewhere.has(r.id) && (!o.only || o.only.has(r.id))
  )
  // top keeps today's queue order; bottom/spread rank by fit score, best first,
  // then pickByOrder takes the tail or evenly spaced rows from that ranking.
  const ranked = (rs: QueueRow[]) =>
    ORDER === "top" ? rs : [...rs].sort((a, b) => fitOf(b.id) - fitOf(a.id))

  const picked: QueueRow[] = []
  log(`\n═══ Next wave: ${next} — ${size} schools${LANE_ONLY ? `, ${LANE_ONLY} only` : ""}, order ${ORDER} ═══\n`)
  let left = size
  for (const lane of ["whatsapp", "email"] as const) {
    if (LANE_ONLY && lane !== LANE_ONLY) continue
    const q = queue.filter((r) => r.lane === lane)
    const laneSize = Math.min(left, q.length)
    if (laneSize === 0) {
      log(`  ${lane}: ${q.length ? "wave already full" : "queue empty"}`)
      continue
    }
    const segs = [...new Set(q.map((r) => r.seg))]
      // tier A/B before C: C is the long tail, and a first impression spent
      // there teaches least. Sudan itself is nearly all C (no student counts
      // yet), so its C stays: a wave reaches schools in Sudan and outside it.
      .filter(
        (s) =>
          !s.endsWith("-C") ||
          s.startsWith("sd-") ||
          q.filter((r) => /-(A|B)$/.test(r.seg)).length < laneSize
      )
    if (!segs.length) {
      log(`  ${lane}: queue empty`)
      continue
    }
    const total = segs.reduce((a, s) => a + score(s), 0)
    let alloc = segs.map((s) => ({
      seg: s,
      avail: q.filter((r) => r.seg === s).length,
      n: Math.max(1, Math.round((score(s) / total) * laneSize)),
    }))
    alloc = alloc.map((a) => ({ ...a, n: Math.min(a.n, a.avail) }))
    // Trim or fill to the lane size, best-scoring segments first.
    alloc.sort((a, b) => score(b.seg) - score(a.seg))
    let sum = alloc.reduce((a, x) => a + x.n, 0)
    for (const a of [...alloc].reverse()) {
      while (sum > laneSize && a.n > 1) (a.n--, sum--)
    }
    for (const a of alloc) {
      while (sum < laneSize && a.n < a.avail) (a.n++, sum++)
    }
    left -= sum
    log(`  ${lane} (${sum} of ${q.length} queued):`)
    for (const a of alloc.filter((x) => x.n > 0)) {
      const s = seg.get(a.seg)
      log(
        `    ${a.seg.padEnd(8)} ${String(a.n).padStart(3)}   (history: ${s ? `${s.replied}/${s.reached} replied` : "unmeasured"})`
      )
    }
    log("")
    for (const a of alloc.filter((x) => x.n > 0))
      picked.push(
        ...pickByOrder(ranked(q.filter((r) => r.seg === a.seg)), a.n, ORDER)
      )
    if (showCommands) {
      for (const a of alloc.filter((x) => x.n > 0))
        log(
          `    pnpm crm:funnel-tick --lane=${lane} --segment=${a.seg} --limit=${a.n} --wave=${next} --apply`
        )
      log("")
    }
  }
  if (ORDER !== "top" || LANE_ONLY)
    log(
      `  drawn (${picked.length}, ${ORDER}): ${picked.map((r) => `${r.id} [${fitOf(r.id)}]`).join(", ")}\n  (a proposal pins these ids: tick sends to the proposal's recipients, not the segment head)\n`
    )
  return { picked, fitOf }
}
