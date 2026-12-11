/**
 * Fit score — how likely a school is to be worth a first message (hogwarts#594).
 * Pure: no fs, no network, no school data. 0–100, three tiers.
 *
 * Weights (sum 100). Judgment, not fitted — revisit once replies exist:
 *   pays      20  private / international / chain words in the name
 *                 (a private school buys software; a government one rarely can)
 *   branches  15  3+ rows in the same name family = a chain (8 for two):
 *                 one yes can cover several sites
 *   mobile    15  a verified mobile: WhatsApp reaches a person
 *   email     10  a valid email
 *   both       5  mobile AND email: a second door if one stays closed
 *   abroad    10  Sudanese school outside Sudan (originCountry SD, country not SD):
 *                 hard-currency fees, parents who pay online
 *   city      10  Khartoum / Omdurman / Port Sudan in the name or the address
 *   facebook   5  a Facebook page: the school is alive online
 *   name      10  a name worth pasting into an opener (not debris, not a stub)
 *   google     8  Google reviews (hogwarts#606): log-scaled count up to 6 plus a
 *                 rating term up to 2, from src/lib/crm/places.ts. A bonus ABOVE the
 *                 100: the total is capped at 100, so it can lift a school that has
 *                 little else but never changes a school with no Google data.
 * An on-hold chain (already talking to us) scores 0 — nobody cold-opens it.
 *
 * Tier: A >= 60, B >= 35, else C.
 */

import { GOOGLE_POINTS, googleSignal } from "@/lib/crm/places"

export interface ScoreInput {
  name?: string | null
  country?: string | null
  originCountry?: string | null
  sourceReference?: string | null
  /** Twenty LINKS field: { primaryLinkUrl }. */
  facebook?: { primaryLinkUrl?: string | null } | null
  address?: { addressCity?: string | null; addressState?: string | null } | null
  addressText?: string | null
  /** Google Places (hogwarts#606): userRatingCount and rating, when looked up. */
  googleReviews?: number | null
  googleRating?: number | null
  /** Derived by the caller (needs the phone/email parsers). */
  hasMobile?: boolean
  hasEmail?: boolean
  /** isJunkName(name), from the caller. */
  junk?: boolean
  /** isHeld(name, hold): a chain already in conversation. */
  held?: boolean
}

export interface ScoreContext {
  /** familyKey(name) → how many rows share it (see `branchCounts`). */
  branches?: ReadonlyMap<string, number>
}

export interface ScoreResult {
  score: number
  tier: "A" | "B" | "C"
  signals: Record<string, number>
}

export const WEIGHTS = {
  pays: 20,
  branches: 15,
  mobile: 15,
  email: 10,
  both: 5,
  abroad: 10,
  city: 10,
  facebook: 5,
  name: 10,
  google: GOOGLE_POINTS,
} as const

const PAYS = /خاص|مدارس|عالمي|international|private/i
const BIG_CITY = /خرطوم|[أا]م ?درمان|بور ?تسودان|بور ?سودان|khartoum|omdurman|port ?sudan/i
const BRANCH_SPLIT = /\s[-–—]\s|فرع|قسم|branch|campus/i

/** Arabic letters folded so «الابداع» finds «الإبداع». */
export const fold = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[ً-ْـ]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/\s+/g, " ")
    .trim()

/** The name without its branch/section suffix: "X school - West" and "X school" share a family. */
export function familyKey(name: string): string {
  return fold(name.split(BRANCH_SPLIT)[0] ?? name)
}

export function branchCounts(names: readonly string[]): Map<string, number> {
  const m = new Map<string, number>()
  for (const n of names) {
    const k = familyKey(n)
    if (k) m.set(k, (m.get(k) ?? 0) + 1)
  }
  return m
}

export const tierOf = (score: number): ScoreResult["tier"] =>
  score >= 60 ? "A" : score >= 35 ? "B" : "C"

export function scoreSchool(c: ScoreInput, ctx: ScoreContext = {}): ScoreResult {
  const name = (c.name ?? "").trim()
  if (c.held) return { score: 0, tier: "C", signals: { held: 0 } }

  const where = [
    name,
    c.address?.addressCity,
    c.address?.addressState,
    c.addressText,
  ].join(" ")
  const n = ctx.branches?.get(familyKey(name)) ?? 1
  const abroad =
    (c.originCountry ?? "").toUpperCase() === "SD" &&
    (c.country ?? "").toUpperCase() !== "SD" &&
    (c.country ?? "") !== ""
  const fb =
    (c.sourceReference ?? "").toLowerCase().startsWith("fb") ||
    !!(c.facebook?.primaryLinkUrl ?? "").trim()
  const nameOk = !c.junk && name.length >= 6 && name.length <= 90

  const signals: Record<string, number> = {
    pays: PAYS.test(name) ? WEIGHTS.pays : 0,
    branches: n >= 3 ? WEIGHTS.branches : n === 2 ? 8 : 0,
    mobile: c.hasMobile ? WEIGHTS.mobile : 0,
    email: c.hasEmail ? WEIGHTS.email : 0,
    both: c.hasMobile && c.hasEmail ? WEIGHTS.both : 0,
    abroad: abroad ? WEIGHTS.abroad : 0,
    city: BIG_CITY.test(where) ? WEIGHTS.city : 0,
    facebook: fb ? WEIGHTS.facebook : 0,
    name: nameOk ? WEIGHTS.name : 0,
    google: googleSignal(c.googleReviews, c.googleRating),
  }
  const score = Math.min(
    100,
    Object.values(signals).reduce((a, b) => a + b, 0)
  )
  return { score, tier: tierOf(score), signals }
}

export type DrawOrder = "top" | "bottom" | "spread"

/**
 * Pick `n` from `ranked` (best score first). top = the head; bottom = the tail,
 * lowest first; spread = evenly spaced from the best to the worst.
 */
export function pickByOrder<T>(ranked: readonly T[], n: number, order: DrawOrder): T[] {
  const k = Math.max(0, Math.min(n, ranked.length))
  if (order === "bottom") return ranked.slice(ranked.length - k).reverse()
  if (order === "spread") {
    const out: T[] = []
    if (k === 1) return [ranked[Math.floor((ranked.length - 1) / 2)]]
    for (let i = 0; i < k; i++) out.push(ranked[Math.round((i * (ranked.length - 1)) / (k - 1))])
    return out
  }
  return ranked.slice(0, k)
}
