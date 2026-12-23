/**
 * The wave gate — pure half (no fs, no network).
 *
 * ONE human yes per wave: the owner approves a wave's recipients and the exact
 * message bodies once. The approval is a hash of each variant's RENDERED body
 * template (subject + body, with {video} and {deck} resolved, {school} left as
 * the only per-recipient hole), so editing the copy — or swapping the film or
 * the deck link — silently invalidates an approved wave.
 *
 * The proposal file holds ids and hashes only (this repo is public):
 *   scripts/crm/.data/waves/<wave>.proposal.json
 */
import { createHash } from "node:crypto"

import { priceTable } from "./personal"
import type { DrawOrder } from "./score"
import {
  followUpVariant,
  type Lane,
  type Variant,
  type VideoAsset,
} from "./waves"

export interface ProposalRow {
  companyId: string
  lane: Lane
  segment: string
  variantId: string
  /** Fit score (0-100) at the time of the draw; informational, not hashed. */
  score?: number
}

export interface Proposal {
  wave: string
  createdAt: string
  lane: Lane | "mixed"
  size: number
  /** How the draw ranked the queue (absent = top, the original behaviour). */
  order?: DrawOrder
  /** A newer proposal replaced this one: nothing in it may send. */
  superseded?: boolean
  variants: { id: string; bodyHash: string }[]
  /**
   * The follow-up templates this wave may send (touch 2), hashed like the
   * openers. Absent on proposals drawn before follow-ups existed: the
   * approval then covers no follow-up and every touch-2 is refused.
   */
  followUps?: { id: string; touch: number; bodyHash: string }[]
  rows: ProposalRow[]
  /** Rolling queue: this wave is a cohort (c1, c2, …) drawn by `tick --rolling`. */
  cohort?: boolean
  /** Rolling queue: the standing policy that stood in for the per-wave yes. */
  policy?: { approvedBy: string; approvedAt: string }
  /** Rolling queue: the person who read the digest and let the next cohort draw. */
  checkpoint?: { resumedBy: string; resumedAt: string }
  approved: null | {
    by: string
    at: string
    bodyHashes: Record<string, string>
  }
}

export interface RenderEnv {
  media?: { video?: VideoAsset }
  deck: string
  /** The phone in the signature. It lives in the shared sending policy, never in this public repo. */
  phone?: string
}

/** The text the owner approves: everything but the school's name. */
export function renderedTemplate(v: Variant, env: RenderEnv): string {
  const video = v.video?.url ?? env.media?.video?.url ?? ""
  const fill = (s: string) =>
    // With no phone the hole stays, so the hash differs and nothing goes out.
    s
      .replaceAll("{video}", video)
      .replaceAll("{deck}", env.deck)
      .replaceAll("{phone}", env.phone || "{phone}")
  const text = [v.subject ? fill(v.subject) : "", ...v.body.map(fill)].join("\n")
  // The yes covers the prices too: a changed price list asks again.
  return text.includes("{price}") ? `${text}\n${priceTable()}` : text
}

export function bodyHash(v: Variant, env: RenderEnv): string {
  return createHash("sha256").update(renderedTemplate(v, env)).digest("hex")
}

export function laneOf(rows: { lane: Lane }[]): Proposal["lane"] {
  const lanes = new Set(rows.map((r) => r.lane))
  return lanes.size === 1 ? [...lanes][0] : "mixed"
}

/** Touches the wave approval covers beyond the opener (templates only). */
export const FOLLOWUP_TOUCHES = [2]

/** Every active follow-up template for the lanes the rows use. */
export function followUpsFor(
  rows: ProposalRow[],
  variants: Variant[],
  env: RenderEnv
): NonNullable<Proposal["followUps"]> {
  const lanes = new Set(rows.map((r) => r.lane))
  const out = new Map<string, { id: string; touch: number; bodyHash: string }>()
  for (const v of variants)
    if (
      v.active &&
      lanes.has(v.lane) &&
      v.touch !== undefined &&
      FOLLOWUP_TOUCHES.includes(v.touch)
    )
      out.set(v.id, { id: v.id, touch: v.touch, bodyHash: bodyHash(v, env) })
  return [...out.values()].sort((a, b) => a.id.localeCompare(b.id))
}

export function buildProposal(
  wave: string,
  rows: ProposalRow[],
  variants: Variant[],
  env: RenderEnv,
  now = new Date(),
  order: DrawOrder = "top"
): Proposal {
  const ids = [...new Set(rows.map((r) => r.variantId))].sort()
  return {
    wave,
    createdAt: now.toISOString(),
    lane: laneOf(rows),
    size: rows.length,
    order,
    variants: ids.map((id) => {
      const v = variants.find((x) => x.id === id)
      if (!v) throw new Error(`variant "${id}" is not in the registry`)
      return { id, bodyHash: bodyHash(v, env) }
    }),
    followUps: followUpsFor(rows, variants, env),
    rows,
    approved: null,
  }
}

/**
 * The next free wave id. A wave id is taken by a sent ledger or by any
 * proposal, superseded ones included: a superseded wave keeps its id forever,
 * so a new draw never lands on an old approval.
 */
export function nextWaveId(taken: Iterable<string>): string {
  let max = 0
  for (const id of taken) {
    const m = /^w(\d+)$/.exec(id)
    if (m) max = Math.max(max, Number(m[1]))
  }
  return `w${max + 1}`
}

/** Mark a proposal replaced. Approved or not, nothing in it may send again. */
export function supersedeProposal(p: Proposal): Proposal {
  return { ...p, superseded: true }
}

export function approveProposal(
  p: Proposal,
  by: string,
  now = new Date()
): Proposal {
  if (p.superseded)
    throw new Error(`proposal ${p.wave} is superseded — draw a new one`)
  return {
    ...p,
    approved: {
      by,
      at: now.toISOString(),
      bodyHashes: Object.fromEntries(
        [...p.variants, ...(p.followUps ?? [])].map((v) => [v.id, v.bodyHash])
      ),
    },
  }
}

/**
 * May this recipient get this variant right now? Every refusal carries its
 * reason, because tick prints it and a refused row must be explainable.
 */
export function checkApproval(
  p: Proposal | null,
  companyId: string,
  variants: Variant[],
  env: RenderEnv
): { ok: true; variantId: string } | { ok: false; why: string } {
  if (!p) return { ok: false, why: "no proposal file for this wave" }
  if (p.superseded)
    return {
      ok: false,
      why: `wave ${p.wave} was superseded by a newer proposal`,
    }
  if (!p.approved)
    return { ok: false, why: `wave ${p.wave} has no approval (approved: null)` }
  const row = p.rows.find((r) => r.companyId === companyId)
  if (!row)
    return { ok: false, why: `not in the approved recipient list of ${p.wave}` }
  const v = variants.find((x) => x.id === row.variantId)
  if (!v) return { ok: false, why: `variant ${row.variantId} no longer exists` }
  const approved = p.approved.bodyHashes[row.variantId]
  if (!approved)
    return { ok: false, why: `variant ${row.variantId} was never approved` }
  if (approved !== bodyHash(v, env))
    return {
      ok: false,
      why: `variant ${row.variantId} changed since approval (text, film or deck link) — re-propose and re-approve`,
    }
  return { ok: true, variantId: row.variantId }
}

/**
 * May this recipient get the follow-up for `touch` right now? The template is
 * the one registered for the opener's lane + language; it must be in the
 * approval's hashes (so one added after the yes is "never approved") and its
 * rendered body must still hash the same.
 */
export function checkFollowUp(
  p: Proposal | null,
  companyId: string,
  touch: number,
  variants: Variant[],
  env: RenderEnv
): { ok: true; variant: Variant } | { ok: false; why: string } {
  if (!p) return { ok: false, why: "no proposal file for this wave" }
  if (p.superseded)
    return {
      ok: false,
      why: `wave ${p.wave} was superseded by a newer proposal`,
    }
  if (!p.approved)
    return { ok: false, why: `wave ${p.wave} has no approval (approved: null)` }
  const row = p.rows.find((r) => r.companyId === companyId)
  if (!row)
    return { ok: false, why: `not in the approved recipient list of ${p.wave}` }
  const opener = variants.find((x) => x.id === row.variantId)
  const v = followUpVariant(variants, row.lane, opener?.lang ?? "ar", touch)
  if (!v)
    return {
      ok: false,
      why: `no active touch-${touch} template for ${row.lane}`,
    }
  const approved = p.approved.bodyHashes[v.id]
  if (!approved)
    return {
      ok: false,
      why: `follow-up ${v.id} was never approved with ${p.wave}`,
    }
  if (approved !== bodyHash(v, env))
    return {
      ok: false,
      why: `follow-up ${v.id} changed since approval (text, film or deck link) — re-propose and re-approve`,
    }
  return { ok: true, variant: v }
}
