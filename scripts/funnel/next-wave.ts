/**
 * Plan the next wave — PRINTS the commands, never runs them.
 *
 *   pnpm crm:funnel-next-wave                 plan wN+1 from the ledgers + queue
 *   pnpm crm:funnel-next-wave --size=20       override the wave size
 *   pnpm crm:funnel-next-wave --lane=whatsapp --size=10   one lane only (a WhatsApp-only wave)
 *   pnpm crm:funnel-next-wave --order=bottom|top|spread   which end of the fit-score ranking
 *                                             to draw from (hogwarts#595): top = today's queue
 *                                             head (default), bottom = lowest scores first,
 *                                             spread = evenly across the ranking. Scores are
 *                                             computed in-process, no --apply needed first.
 *
 * A wave is the shortlist: 10 schools in total across lanes, WhatsApp first
 * (D-20261202-sales-wave-yes). It steps up the ramp (10 → 20 → 30) only after
 * a wave delivered to at least 80% of the schools it reached for (a fresh sender domain and a
 * fresh WhatsApp number both warm up, and a burned one is gone). Within a
 * lane, schools are split across segments (rail-tier) in proportion to a
 * smoothed reply rate — (replied+1)/(reached+2), so an unmeasured segment
 * starts at 50% and is never starved — with at least one school per segment
 * that has a queue. The variant split (~80/20 incumbent/challenger) happens
 * inside tick per school; this plan only decides WHO.
 *
 * THE WAVE GATE (one human yes per wave):
 *   --propose               write scripts/crm/.data/waves/<wN+1>.proposal.json
 *                           (ids + body hashes only; "approved": null)
 *   --propose --wave=w1     the same for an existing queued ledger
 *   --supersede <wave>      mark a proposal replaced; it can no longer be approved or sent
 *   --approve <wave> --by <login>
 *                           stamp the proposal; tick --apply refuses every row
 *                           of a wave without it, or whose variant text / film
 *                           changed since
 *
 * Sending to a real school is Abdout's typed act: this prints the exact
 * `crm:funnel-tick … --apply` lines for him to run, and nothing else.
 */
import {
  approveProposal,
  buildProposal,
  supersedeProposal,
  type ProposalRow,
} from "@/lib/funnel/proposal"
import { pickByOrder, type DrawOrder } from "@/lib/funnel/score"
import {
  chooseVariant,
  langFor,
  variantStats,
  type LedgerRow,
  type WaveLedger,
} from "@/lib/funnel/waves"

import { twentyClient } from "../crm/twenty-rest"
import { fitScores, type FitCompany } from "./fit"
import { argv, DECK_URL, flag, loadEnv } from "./lib"
import { buildQueue, isTarget, type Company, type QueueRow } from "./queue"
import {
  loadAllLedgers,
  loadHold,
  loadLedger,
  loadProposal,
  loadProposals,
  loadVariants,
  proposalFile,
  renderEnv,
  saveProposal,
} from "./store"

loadEnv()

const RAMP = [10, 20, 30]

const PROPOSE = flag("propose")

const ORDER = (argv("order", "top") || "top") as DrawOrder
if (!["top", "bottom", "spread"].includes(ORDER))
  throw new Error(`--order=${ORDER}: use top, bottom or spread`)
const LANE_ONLY = argv("lane")
if (LANE_ONLY && LANE_ONLY !== "whatsapp" && LANE_ONLY !== "email")
  throw new Error(`--lane=${LANE_ONLY}: use whatsapp or email`)

/** `--name value` or `--name=value` — the Machine app uses the first form. */
function opt(name: string): string {
  const args = process.argv.slice(2)
  const i = args.findIndex((x) => x === `--${name}` || x.startsWith(`--${name}=`))
  if (i < 0) return ""
  if (args[i].includes("=")) return args[i].split("=").slice(1).join("=")
  const nxt = args[i + 1]
  return nxt && !nxt.startsWith("--") ? nxt : ""
}

function approve() {
  const wave = opt("approve")
  const by = opt("by")
  if (!wave || !by)
    throw new Error("usage: next-wave.ts --approve <wave> --by <login>")
  const p = loadProposal(wave)
  if (!p) throw new Error(`no proposal for ${wave} — run --propose first`)
  if (p.superseded)
    throw new Error(`proposal ${wave} is superseded — run --propose for a new wave`)
  // The owner approves what the proposal showed. If the copy, film or deck
  // link moved since it was drawn, refuse: re-propose, review, then approve.
  const fresh = buildProposal(wave, p.rows, loadVariants(), renderEnv(DECK_URL))
  const stale = fresh.variants.filter(
    (v) => p.variants.find((x) => x.id === v.id)?.bodyHash !== v.bodyHash
  )
  // Follow-up templates are part of the yes. A proposal drawn before they
  // existed takes today's; one that lists them must still match.
  const staleFollow = (p.followUps ?? []).filter(
    (f) => fresh.followUps?.find((x) => x.id === f.id)?.bodyHash !== f.bodyHash
  )
  if (stale.length || staleFollow.length)
    throw new Error(
      `proposal ${wave} is stale: ${[...stale, ...staleFollow].map((v) => v.id).join(", ")} changed since it was drawn — run --propose again`
    )
  const out = approveProposal({ ...p, followUps: p.followUps ?? fresh.followUps }, by)
  saveProposal(out)
  console.log(
    `${wave} approved by ${by}: ${out.size} recipients, variants ${out.variants.map((v) => `${v.id} ${v.bodyHash.slice(0, 8)}`).join(", ")}, follow-ups ${(out.followUps ?? []).map((v) => `${v.id} ${v.bodyHash.slice(0, 8)}`).join(", ") || "none"}\n→ ${proposalFile(wave)}`
  )
}

function supersede() {
  const wave = opt("supersede")
  if (!wave) throw new Error("usage: next-wave.ts --supersede <wave>")
  const p = loadProposal(wave)
  if (!p) throw new Error(`no proposal for ${wave}`)
  saveProposal(supersedeProposal(p))
  console.log(`${wave} superseded — approve and the send gate now refuse it${p.approved ? " (it WAS approved)" : ""}`)
}

/** Propose an EXISTING queued ledger (e.g. w1): same recipients, today's active variants. */
async function proposeExisting(wave: string) {
  const l = loadLedger(wave)
  if (!l.rows.length) throw new Error(`ledger ${wave} is empty or missing`)
  const sent = l.rows.filter((r) => r.status === "sent").length
  if (sent)
    throw new Error(`${wave} already has ${sent} sent row(s) — propose a new wave`)
  const variants = loadVariants()
  const stats = variantStats(loadAllLedgers())
  // A wave drawn before the target was Sudanese schools may hold rows that are not.
  const hold = loadHold()
  const byId = new Map(
    ((await twentyClient().all("companies")) as unknown as Company[]).map(
      (c) => [c.id, c]
    )
  )
  const keep = l.rows.filter((r) => {
    const c = byId.get(r.companyId)
    return !!c && isTarget(c, hold)
  })
  console.log(`${wave}: ${keep.length} of ${l.rows.length} schools fit the target`)
  if (!keep.length) throw new Error(`${wave}: no school left to propose`)
  const rows: ProposalRow[] = keep.map((r) => ({
    companyId: r.companyId,
    lane: r.lane,
    segment: r.seg,
    variantId: chooseVariant(
      r.companyId,
      r.lane,
      variants,
      stats,
      langFor(r.name, r.seg.split("-")[0])
    ).id,
  }))
  writeProposal(wave, rows)
}

function writeProposal(wave: string, rows: ProposalRow[], order: DrawOrder = "top") {
  // The owner said yes to those schools and texts: never draw over it.
  const old = loadProposal(wave)
  if (old?.approved) {
    console.log(
      `\nproposal ${wave} is already approved by ${old.approved.by} — kept as it is; send it first`
    )
    return
  }
  const p = buildProposal(wave, rows, loadVariants(), renderEnv(DECK_URL), new Date(), order)
  const f = saveProposal(p)
  console.log(
    `\nproposal ${wave}: ${p.size} recipients (${p.lane}), variants ${p.variants.map((v) => `${v.id} ${v.bodyHash.slice(0, 8)}`).join(", ")}, follow-ups ${(p.followUps ?? []).map((v) => v.id).join(", ") || "none"}\n→ ${f}\nApprove: pnpm crm:funnel-next-wave --approve ${wave} --by <login>`
  )
}

async function main() {
  if (process.argv.some((x) => x === "--approve" || x.startsWith("--approve=")))
    return approve()
  if (process.argv.some((x) => x === "--supersede" || x.startsWith("--supersede=")))
    return supersede()
  if (PROPOSE && opt("wave")) return proposeExisting(opt("wave"))
  const ledgers: WaveLedger[] = loadAllLedgers().filter((l) =>
    /^w\d+$/.test(l.wave)
  )
  const n = ledgers.length
  const next = `w${n + 1}`
  // Step up the ramp only on waves that delivered: ≥80% of rows not bounced
  // or failed. A burned number or a bad list keeps the next wave at 10.
  const delivered = ledgers.filter((l) => {
    const sent = l.rows.filter((r) => r.status !== "queued")
    if (sent.length === 0) return false
    const ok = sent.filter(
      (r) => r.status !== "failed" && !r.events.some((e) => e.kind === "bounced")
    )
    return ok.length / sent.length >= 0.8
  }).length
  const size =
    Number(argv("size", "0")) || RAMP[Math.min(delivered, RAMP.length - 1)]

  const last = ledgers.sort((a, b) => a.createdAt.localeCompare(b.createdAt))[
    n - 1
  ]
  if (last) {
    const ageH = (Date.now() - new Date(last.createdAt).getTime()) / 3.6e6
    if (ageH < 72)
      console.log(
        `⚠ ${last.wave} went out ${Math.round(ageH)}h ago — schools answer in days, not hours. Judge it after 72h; planning anyway.`
      )
  }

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
  const queue = buildQueue(allCompanies, hold).filter((r) => !elsewhere.has(r.id))
  // top keeps today's queue order; bottom/spread rank by fit score, best first,
  // then pickByOrder takes the tail or evenly spaced rows from that ranking.
  const ranked = (rs: QueueRow[]) =>
    ORDER === "top" ? rs : [...rs].sort((a, b) => fitOf(b.id) - fitOf(a.id))

  const picked: QueueRow[] = []
  console.log(`\n═══ Next wave: ${next} — ${size} schools${LANE_ONLY ? `, ${LANE_ONLY} only` : ""}, order ${ORDER} ═══\n`)
  let left = size
  for (const lane of ["whatsapp", "email"] as const) {
    if (LANE_ONLY && lane !== LANE_ONLY) continue
    const q = queue.filter((r) => r.lane === lane)
    const laneSize = Math.min(left, q.length)
    if (laneSize === 0) {
      console.log(`  ${lane}: ${q.length ? "wave already full" : "queue empty"}`)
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
      console.log(`  ${lane}: queue empty`)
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
    console.log(`  ${lane} (${sum} of ${q.length} queued):`)
    for (const a of alloc.filter((x) => x.n > 0)) {
      const s = seg.get(a.seg)
      console.log(
        `    ${a.seg.padEnd(8)} ${String(a.n).padStart(3)}   (history: ${s ? `${s.replied}/${s.reached} replied` : "unmeasured"})`
      )
    }
    console.log("")
    for (const a of alloc.filter((x) => x.n > 0))
      picked.push(
        ...pickByOrder(ranked(q.filter((r) => r.seg === a.seg)), a.n, ORDER)
      )
    for (const a of alloc.filter((x) => x.n > 0))
      console.log(
        `    pnpm crm:funnel-tick --lane=${lane} --segment=${a.seg} --limit=${a.n} --wave=${next} --apply`
      )
    console.log("")
  }
  if (ORDER !== "top" || LANE_ONLY)
    console.log(
      `  drawn (${picked.length}, ${ORDER}): ${picked.map((r) => `${r.id} [${fitOf(r.id)}]`).join(", ")}\n  (a proposal pins these ids: tick sends to the proposal's recipients, not the segment head)\n`
    )
  if (PROPOSE) {
    const variants = loadVariants()
    const stats = variantStats(loadAllLedgers())
    writeProposal(
      next,
      picked.map((r) => ({
        companyId: r.id,
        lane: r.lane,
        segment: r.seg,
        variantId: chooseVariant(r.id, r.lane, variants, stats, r.lang).id,
        score: fitOf(r.id),
      })),
      ORDER
    )
  }
  console.log(
    "Dry-run any line first by dropping --apply. The WhatsApp lane posts cards to #hogwarts-funnel; a person sends each one and marks SENT."
  )
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e instanceof Error ? e.message : e)
    process.exit(1)
  }
)
