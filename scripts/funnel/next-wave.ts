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
 *   --approve-policy --by <login>
 *                           ROLLING QUEUE: one standing yes (order bottom, whatsapp, cohorts of
 *                           10, the variants' hashes) for tick --rolling; stales on a template change
 *                           (--lane=email: the same yes for the email clock, policy-email.json;
 *                           --phone "+…" sets the phone of the signature, kept from then on)
 *   --resume <cN> --by <login>
 *                           the checkpoint after a cohort's 10 first touches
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
  nextWaveId,
  supersedeProposal,
  type ProposalRow,
} from "@/lib/funnel/proposal"
import { buildPolicy, checkPolicy, cohortInfo, isComplete, resumeCohort, COHORT_ID } from "@/lib/funnel/cohort"
import type { DrawOrder } from "@/lib/funnel/score"
import {
  chooseVariant,
  marketOf,
  langFor,
  variantStats,
  type LedgerRow,
  type WaveLedger,
} from "@/lib/funnel/waves"

import { twentyClient } from "../crm/twenty-rest"
import { drawWave } from "./draw"
import { argv, DECK_URL, flag, loadEnv } from "./lib"
import { isTarget, type Company } from "./queue"
import {
  loadAllLedgers,
  loadHold,
  loadLedger,
  loadPolicy,
  loadProposal,
  loadProposals,
  loadVariants,
  proposalFile,
  renderEnv,
  savePolicy,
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

/** ROLLING QUEUE: one standing yes for ten-school cohorts (c1, c2, …). */
function approvePolicy() {
  const by = opt("by")
  if (!by) throw new Error("usage: next-wave.ts --approve-policy --by <login>")
  const lane = LANE_ONLY === "email" ? "email" : "whatsapp"
  const env = renderEnv(DECK_URL)
  const phone = opt("phone")
  if (phone && !/^\+\d[\d ]{7,18}$/.test(phone)) throw new Error("--phone: use +966 5…, digits and spaces only")
  const pol = buildPolicy(loadVariants(), phone ? { ...env, phone } : env, by, new Date(), lane)
  if (lane === "email") {
    pol.cap = "enforced by the email clock on every send"
    pol.quietHours = "enforced by the email clock on every send"
  }
  const f = savePolicy(pol)
  console.log(
    `policy approved by ${by}: order ${pol.order}, lane ${pol.lane}, cohorts of ${pol.cohortSize}\n  variants ${pol.variants.map((v) => `${v.id} ${v.bodyHash.slice(0, 8)}`).join(", ")}\n  follow-ups ${pol.followUps.map((v) => `${v.id} ${v.bodyHash.slice(0, 8)}`).join(", ") || "none"}\n  cap + quiet hours: ${pol.cap}; ${pol.quietHours}\n  a changed template, film or deck link stales it: re-run this command\n→ ${f}`
  )
}

/** The checkpoint: a person read the cohort digest and lets the next cohort draw. */
function resume() {
  const wave = opt("resume")
  const by = opt("by")
  if (!wave || !by || !COHORT_ID.test(wave))
    throw new Error("usage: next-wave.ts --resume <cN> --by <login>")
  const p = loadProposal(wave)
  if (!p || !p.cohort) throw new Error(`${wave} is not a rolling cohort`)
  if (p.superseded) throw new Error(`cohort ${wave} is superseded`)
  const info = cohortInfo(p, loadLedger(wave).rows)
  if (!isComplete(info))
    throw new Error(`${wave} has ${info.sent} of ${p.size} sent — nothing to resume yet`)
  saveProposal(resumeCohort(p, by))
  console.log(`${wave} resumed by ${by}: the next cohort may draw (tick --rolling).`)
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
      langFor(r.name, marketOf(r.seg)),
      marketOf(r.seg)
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
  if (process.argv.includes("--approve-policy")) return approvePolicy()
  if (process.argv.some((x) => x === "--resume" || x.startsWith("--resume=")))
    return resume()
  if (process.argv.some((x) => x === "--supersede" || x.startsWith("--supersede=")))
    return supersede()
  if (PROPOSE && opt("wave")) return proposeExisting(opt("wave"))
  const ledgers: WaveLedger[] = loadAllLedgers().filter((l) =>
    /^w\d+$/.test(l.wave)
  )
  const n = ledgers.length
  // A proposal holds its id even unsent or superseded: never draw over it.
  const next = nextWaveId([...ledgers.map((l) => l.wave), ...loadProposals().map((p) => p.wave)])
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

  const { picked, fitOf } = await drawWave({
    next,
    size,
    order: ORDER,
    laneOnly: LANE_ONLY,
    ledgers,
  })
  if (PROPOSE) {
    const variants = loadVariants()
    const stats = variantStats(loadAllLedgers())
    writeProposal(
      next,
      picked.map((r) => ({
        companyId: r.id,
        lane: r.lane,
        segment: r.seg,
        variantId: chooseVariant(r.id, r.lane, variants, stats, r.lang, marketOf(r.seg)).id,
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
