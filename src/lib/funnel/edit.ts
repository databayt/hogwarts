// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
/**
 * Editing a message a person reads in the Machine app — pure half.
 *
 * The registry's rule is "never edit an id that has been sent": a sent body is
 * what its replies are attributed to. So a sent version, or one a wave already
 * said yes to, is kept and retired, and the new words get the next id; the
 * approved wave keeps sending what was approved. A version nobody has received
 * or approved is edited in place. Either way every still-unapproved wave is
 * pointed at the new words, with their hash, so the next yes covers them.
 */
import { bodyHash, type Proposal, type RenderEnv } from "./proposal"
import type { Variant } from "./waves"

export const PLACEHOLDERS = ["{school}", "{deck}", "{video}", "{price}", "{line}"] as const
export const MAX_BODY = 4000

export interface Edit {
  /** The id that now holds the text: the edited one, or its successor. */
  variantId: string
  variants: Variant[]
  /** Only the proposals that changed. */
  proposals: Proposal[]
  /** Approved waves left on the old words. */
  kept: string[]
}

export function nextId(id: string, variants: Variant[]): string {
  const base = id.split("@")[0]
  const taken = variants
    .filter((v) => v.id.split("@")[0] === base)
    .map((v) => Number(v.id.split("@")[1]) || 0)
  return `${base}@${Math.max(0, ...taken) + 1}`
}

export function editVariant(input: {
  id: string
  text: string
  variants: Variant[]
  proposals: Proposal[]
  /** Ids that have already gone out at least once. */
  sent: Set<string>
  env: RenderEnv
  now?: Date
}): Edit {
  const { id, variants, proposals, sent, env, now = new Date() } = input
  const text = input.text.replace(/\r\n?/g, "\n").trim()
  if (!text) throw new Error("the message is empty")
  if (text.length > MAX_BODY)
    throw new Error(`the message is over ${MAX_BODY} characters`)
  const unknown = (text.match(/\{[^{}\n]*\}/g) ?? []).filter(
    (b) => !(PLACEHOLDERS as readonly string[]).includes(b)
  )
  if (unknown.length)
    throw new Error(
      `unknown placeholder ${unknown[0]} — use ${PLACEHOLDERS.join(", ")}`
    )
  const old = variants.find((v) => v.id === id)
  if (!old) throw new Error(`no variant "${id}"`)
  const body = text.split("\n")
  if (body.join("\n") === old.body.join("\n"))
    return { variantId: id, variants, proposals: [], kept: [] }

  const holds = (p: Proposal) =>
    [...p.variants, ...(p.followUps ?? [])].some((v) => v.id === id)
  const live = proposals.filter((p) => !p.superseded && holds(p))
  const kept = live.filter((p) => p.approved).map((p) => p.wave)
  const fork = sent.has(id) || kept.length > 0

  const edited: Variant = fork
    ? {
        ...old,
        id: nextId(id, variants),
        parent: id,
        createdAt: now.toISOString().slice(0, 10),
        hypothesis: `Edited by a person from ${id}.`,
        body,
      }
    : { ...old, body }
  const nextVariants = fork
    ? [
        ...variants.map((v) => (v.id === id ? { ...v, active: false } : v)),
        edited,
      ]
    : variants.map((v) => (v.id === id ? edited : v))

  const hash = bodyHash(edited, env)
  const point = <T extends { id: string; bodyHash: string }>(v: T): T =>
    v.id === id ? { ...v, id: edited.id, bodyHash: hash } : v
  const changed = live
    .filter((p) => !p.approved)
    .map((p) => ({
      ...p,
      variants: p.variants.map(point),
      ...(p.followUps ? { followUps: p.followUps.map(point) } : {}),
      rows: p.rows.map((r) =>
        r.variantId === id ? { ...r, variantId: edited.id } : r
      ),
    }))

  return {
    variantId: edited.id,
    variants: nextVariants,
    proposals: changed,
    kept,
  }
}
