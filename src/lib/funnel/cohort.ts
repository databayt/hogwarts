/**
 * The rolling queue — pure half (no fs, no network, no clock but `now`).
 *
 * One standing POLICY yes replaces the per-wave yes: order, lane, cohort size
 * and the exact variants (body hashes, which cover the film and the deck link).
 * Outreach then rolls in COHORTS of ten (waves `c1`, `c2`, …): a cohort is
 * approved while the policy exists AND its hashes still match today's
 * templates. After ten first touches the roll stops at a CHECKPOINT: the clock
 * (clock.ts) writes the digest and resumes after its pause, or a person does.
 * Replies are never gated here.
 *
 * Policy file (ids + hashes only): scripts/crm/.data/waves/policy.json
 */
import {
  approveProposal,
  bodyHash,
  followUpsFor,
  type Proposal,
  type ProposalRow,
  type RenderEnv,
} from "./proposal"
import type { DrawOrder } from "./score"
import {
  MIN_SAMPLE,
  videoUrlOf,
  type Lane,
  type LedgerRow,
  type Variant,
} from "./waves"

export const COHORT_SIZE = 10
export const COHORT_ID = /^c(\d+)$/
/** Email cohorts (`m1`, `m2`, …): their own ids, so neither clock counts the other's. */
export const MAIL_COHORT_ID = /^m(\d+)$/
export const cohortIdOf = (lane: Lane) => (lane === "email" ? MAIL_COHORT_ID : COHORT_ID)

export interface Policy {
  approvedBy: string
  approvedAt: string
  order: DrawOrder
  lane: Lane
  cohortSize: number
  variants: { id: string; bodyHash: string; film: string }[]
  followUps: { id: string; touch: number; bodyHash: string }[]
  /** Informational: the line's gate enforces these on every send. */
  cap: string
  quietHours: string
  /** The phone in the email signature: shared between the computers with the policy, never in git. */
  signPhone?: string
}

const isOpener = (v: Variant) => v.touch === undefined || v.touch === 1

export function buildPolicy(
  variants: Variant[],
  env: RenderEnv,
  by: string,
  now = new Date(),
  lane: Lane = "whatsapp",
  cohortSize = COHORT_SIZE
): Policy {
  const openers = variants
    .filter((v) => v.active && v.lane === lane && isOpener(v))
    .sort((a, b) => a.id.localeCompare(b.id))
  if (!openers.length) throw new Error(`no active ${lane} opener to approve`)
  return {
    approvedBy: by,
    approvedAt: now.toISOString(),
    order: "bottom",
    lane,
    cohortSize,
    variants: openers.map((v) => ({
      id: v.id,
      bodyHash: bodyHash(v, env),
      film: videoUrlOf(v, env.media),
    })),
    followUps: followUpsFor([{ lane } as ProposalRow], variants, env),
    ...(env.phone ? { signPhone: env.phone } : {}),
    cap: "enforced by the sales line's daily cap on every send",
    quietHours: "enforced by the sales line's hours gate on every send",
  }
}

export type PolicyCheck = { ok: true } | { ok: false; why: string }

export const REAPPROVE = "pnpm crm:funnel-next-wave --approve-policy --by <login>"

/** Does the policy still describe today's templates? */
export function checkPolicy(
  policy: Policy | null,
  variants: Variant[],
  env: RenderEnv
): PolicyCheck {
  if (!policy)
    return { ok: false, why: `no policy — run: ${REAPPROVE}` }
  const bad: string[] = []
  for (const pv of policy.variants) {
    const v = variants.find((x) => x.id === pv.id)
    if (!v) bad.push(`${pv.id} (gone)`)
    else if (bodyHash(v, env) !== pv.bodyHash)
      bad.push(`${pv.id} (text, film or deck link changed)`)
  }
  for (const v of variants)
    if (
      v.active &&
      v.lane === policy.lane &&
      isOpener(v) &&
      !policy.variants.some((p) => p.id === v.id)
    )
      bad.push(`${v.id} (new active variant, never approved)`)
  for (const pf of policy.followUps) {
    const v = variants.find((x) => x.id === pf.id)
    if (!v) bad.push(`${pf.id} (gone)`)
    else if (bodyHash(v, env) !== pf.bodyHash)
      bad.push(`${pf.id} (changed)`)
  }
  for (const f of followUpsFor([{ lane: policy.lane } as ProposalRow], variants, env))
    if (!policy.followUps.some((p) => p.id === f.id))
      bad.push(`${f.id} (new follow-up, never approved)`)
  return bad.length
    ? {
        ok: false,
        why: `the policy is stale — ${bad.join("; ")}. Re-approve it: ${REAPPROVE}`,
      }
    : { ok: true }
}

/** Stamp a freshly drawn cohort proposal as approved by the policy. */
export function stampCohort(
  p: Proposal,
  policy: Policy,
  now = new Date()
): Proposal {
  const stray = p.variants.filter(
    (v) => !policy.variants.some((x) => x.id === v.id && x.bodyHash === v.bodyHash)
  )
  if (stray.length)
    throw new Error(
      `cohort ${p.wave} uses ${stray.map((v) => v.id).join(", ")} outside the policy — re-approve the policy`
    )
  const a = approveProposal(p, `policy:${policy.approvedBy}`, now)
  return {
    ...a,
    cohort: true,
    policy: { approvedBy: policy.approvedBy, approvedAt: policy.approvedAt },
  }
}

export function resumeCohort(p: Proposal, by: string, now = new Date()): Proposal {
  return { ...p, checkpoint: { resumedBy: by, resumedAt: now.toISOString() } }
}

// ── the state machine ────────────────────────────────────────────────────────

export interface CohortInfo {
  id: string
  /** Recipients this cohort owes an opener (size, capped by what the draw found). */
  target: number
  /** Openers that left (ledger rows with status "sent"). */
  sent: number
  /** Schools the line refused for good (bad number, opted out, already replied) or that left the queue. */
  skipped?: number
  resumed: boolean
  superseded?: boolean
}

export type CohortAction =
  | { kind: "draw"; id: string }
  | { kind: "continue"; id: string; remaining: number }
  | { kind: "refuse"; id?: string; why: string }

const num = (id: string) => Number(/^[cm](\d+)$/.exec(id)?.[1] ?? 0)

/** A skipped school is settled too: without it one bad number would hold a cohort open for ever. */
const settled = (c: CohortInfo) => c.sent + (c.skipped ?? 0)

export const isComplete = (c: CohortInfo) => settled(c) >= c.target

export function nextCohortId(all: { id: string }[], lane: Lane = "whatsapp"): string {
  const ids = all.filter((c) => cohortIdOf(lane).test(c.id)).map((c) => num(c.id))
  return `${lane === "email" ? "m" : "c"}${Math.max(0, ...ids) + 1}`
}

export function nextCohortAction(
  cohorts: CohortInfo[],
  policy: PolicyCheck,
  lane: Lane = "whatsapp"
): CohortAction {
  if (!policy.ok) return { kind: "refuse", why: policy.why }
  const live = cohorts
    .filter((c) => cohortIdOf(lane).test(c.id) && !c.superseded)
    .sort((a, b) => num(a.id) - num(b.id))
  const cur = live[live.length - 1]
  if (!cur) return { kind: "draw", id: nextCohortId(cohorts, lane) }
  if (!isComplete(cur))
    return { kind: "continue", id: cur.id, remaining: cur.target - settled(cur) }
  if (!cur.resumed)
    return {
      kind: "refuse",
      id: cur.id,
      why: `Checkpoint ${cur.id}: ${cur.sent} sent — read the digest, then \`pnpm crm:funnel-next-wave --resume ${cur.id} --by <login>\``,
    }
  return { kind: "draw", id: nextCohortId(cohorts, lane) }
}

export const sentCount = (rows: LedgerRow[]) =>
  rows.filter((r) => r.status === "sent").length

export const skippedCount = (rows: LedgerRow[]) =>
  rows.filter((r) => r.status === "failed").length

/** Where one cohort stands, from its proposal and its ledger rows. */
export const cohortInfo = (p: Proposal, rows: LedgerRow[]): CohortInfo => ({
  id: p.wave,
  target: p.size,
  sent: sentCount(rows),
  skipped: skippedCount(rows),
  resumed: !!p.checkpoint,
  superseded: p.superseded,
})

// ── the digest ───────────────────────────────────────────────────────────────

const has = (r: LedgerRow, k: string) => r.events.some((e) => e.kind === k)
const QUALIFIED_STAGES = ["DISCOVERY", "DEMO", "TRIAL", "PILOT", "PAID"]
/** A person took the conversation over: a `note` event that says so. */
const HANDOFF = /hand-?off|take-?over|handed|human/i

export interface Rates {
  n: number
  delivered: number
  read: number
  replied: number
}

export interface CohortDigest {
  cohort: string
  drawn: number
  sent: number
  failed: number
  delivered: number
  read: number
  replied: number
  optedOut: number
  qualified: number
  handoffs: number
  scoreVsReply: { repliedAvg: number | null; silentAvg: number | null }
  /** Across every cohort, only once n >= MIN_SAMPLE sends. */
  cumulative: Rates | null
  changes: string[]
}

const avg = (xs: number[]) =>
  xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null

export function digestCohort(
  cohort: string,
  rows: LedgerRow[],
  opts: {
    scoreOf?: Map<string, number>
    /** Twenty stage per company id, when it could be read. */
    stageOf?: Map<string, string>
    allCohortRows?: LedgerRow[]
  } = {}
): CohortDigest {
  const sent = rows.filter((r) => r.status === "sent")
  const seen = (r: LedgerRow) => has(r, "delivered") || has(r, "read")
  const replied = sent.filter((r) => has(r, "replied"))
  const silent = sent.filter((r) => !has(r, "replied"))
  const scoreOf = opts.scoreOf ?? new Map<string, number>()
  const sc = (rs: LedgerRow[]) =>
    rs.map((r) => scoreOf.get(r.companyId)).filter((x): x is number => x !== undefined)
  const all = (opts.allCohortRows ?? rows).filter((r) => r.status === "sent")
  const d: CohortDigest = {
    cohort,
    drawn: rows.length,
    sent: sent.length,
    failed: rows.filter((r) => r.status === "failed").length,
    delivered: sent.filter(seen).length,
    read: sent.filter((r) => has(r, "read")).length,
    replied: replied.length,
    optedOut: sent.filter((r) => has(r, "opted_out")).length,
    qualified: sent.filter((r) =>
      QUALIFIED_STAGES.includes(opts.stageOf?.get(r.companyId) ?? "")
    ).length,
    handoffs: sent.filter((r) =>
      r.events.some((e) => e.kind === "note" && HANDOFF.test(e.note ?? ""))
    ).length,
    scoreVsReply: { repliedAvg: avg(sc(replied)), silentAvg: avg(sc(silent)) },
    cumulative:
      all.length >= MIN_SAMPLE
        ? {
            n: all.length,
            delivered: all.filter(seen).length / all.length,
            read: all.filter((r) => has(r, "read")).length / all.length,
            replied: all.filter((r) => has(r, "replied")).length / all.length,
          }
        : null,
    changes: [],
  }
  d.changes = suggestChanges(d)
  return d
}

/** One or two concrete moves for the next cohort, from the numbers only. */
export function suggestChanges(d: CohortDigest): string[] {
  const out: string[] = []
  if (d.sent === 0) return ["Nothing sent yet: no change to propose."]
  // A mailbox gives no delivery receipt; its bad news is the bounce, and the email clock brakes on it.
  if (!MAIL_COHORT_ID.test(d.cohort) && d.sent >= 5 && d.delivered / d.sent < 0.8)
    out.push(
      `Only ${d.delivered} of ${d.sent} show delivered: check the line's number health before the next cohort (the same opener may be fine).`
    )
  if (d.optedOut > 0)
    out.push(
      `${d.optedOut} opt-out(s): read them, then soften the opener or its ask with \`pnpm crm:funnel-learn --propose\`; a new variant needs the policy re-approved.`
    )
  const { repliedAvg: r, silentAvg: s } = d.scoreVsReply
  if (d.replied >= 2 && r !== null && s !== null && r - s >= 10)
    out.push(
      `Repliers score ${r} vs ${s} for the silent: fit predicts replies here, so the next cohort may draw --order=spread or top to confirm.`
    )
  if (d.sent >= MIN_SAMPLE && d.replied === 0 && d.read > 0)
    out.push(
      `${d.read} read, 0 replied: the opener's ask is the weak step; propose a challenger with a smaller ask.`
    )
  if (!out.length)
    out.push("No signal strong enough to change anything: keep the same policy for the next cohort.")
  return out.slice(0, 2)
}

/** Ids and counts only: safe for an issue comment (no names, no phones, no reply text). */
export function issueSummary(d: CohortDigest, companyIds: string[]): string {
  return [
    `Cohort ${d.cohort}: ${d.sent} sent, ${d.delivered} delivered, ${d.read} read, ${d.replied} replied, ${d.qualified} qualified, ${d.handoffs} handoff(s), ${d.optedOut} opt-out(s).`,
    `CRM ids: ${companyIds.join(", ")}`,
    ...d.changes.map((c) => `Next: ${c}`),
  ].join("\n")
}
