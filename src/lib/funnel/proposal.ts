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

import type { Lane, Variant, VideoAsset } from "./waves"

export interface ProposalRow {
  companyId: string
  lane: Lane
  segment: string
  variantId: string
}

export interface Proposal {
  wave: string
  createdAt: string
  lane: Lane | "mixed"
  size: number
  variants: { id: string; bodyHash: string }[]
  rows: ProposalRow[]
  approved: null | {
    by: string
    at: string
    bodyHashes: Record<string, string>
  }
}

export interface RenderEnv {
  media?: { video?: VideoAsset }
  deck: string
}

/** The text the owner approves: everything but the school's name. */
export function renderedTemplate(v: Variant, env: RenderEnv): string {
  const video = v.video?.url ?? env.media?.video?.url ?? ""
  const fill = (s: string) =>
    s.replaceAll("{video}", video).replaceAll("{deck}", env.deck)
  return [v.subject ? fill(v.subject) : "", ...v.body.map(fill)].join("\n")
}

export function bodyHash(v: Variant, env: RenderEnv): string {
  return createHash("sha256").update(renderedTemplate(v, env)).digest("hex")
}

export function laneOf(rows: { lane: Lane }[]): Proposal["lane"] {
  const lanes = new Set(rows.map((r) => r.lane))
  return lanes.size === 1 ? [...lanes][0] : "mixed"
}

export function buildProposal(
  wave: string,
  rows: ProposalRow[],
  variants: Variant[],
  env: RenderEnv,
  now = new Date()
): Proposal {
  const ids = [...new Set(rows.map((r) => r.variantId))].sort()
  return {
    wave,
    createdAt: now.toISOString(),
    lane: laneOf(rows),
    size: rows.length,
    variants: ids.map((id) => {
      const v = variants.find((x) => x.id === id)
      if (!v) throw new Error(`variant "${id}" is not in the registry`)
      return { id, bodyHash: bodyHash(v, env) }
    }),
    rows,
    approved: null,
  }
}

export function approveProposal(
  p: Proposal,
  by: string,
  now = new Date()
): Proposal {
  return {
    ...p,
    approved: {
      by,
      at: now.toISOString(),
      bodyHashes: Object.fromEntries(p.variants.map((v) => [v.id, v.bodyHash])),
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
