/**
 * Google Places enrichment — the pure half (hogwarts#606).
 *
 * No fs, no network, no env. `scripts/crm/places-enrich.ts` does the I/O and
 * calls these for every decision that spends quota or writes a phone:
 *
 *   gapLane        which unreachable schools to look up, and in what order
 *   matchCandidate accept or reject what Text Search returned (reject on doubt)
 *   capCheck       the HARD monthly cap on Place Details
 *   classifyPhone  Google's phone → E.164 + mobile or landline
 *   googleSignal   reviews → a small fit-score term (re-used by score.ts)
 *
 * A wrong phone on a cold WhatsApp opener is worse than none, so every
 * judgment here leans toward "no".
 */

/** Place Details Enterprise: 1,000 free a month. We stop 50 short of it. */
export const DETAILS_CAP = 950
/**
 * Text Search with displayName/formattedAddress is the Pro SKU, which has its
 * own free allowance (5,000/month). Capped apart, with the same kind of margin.
 */
export const SEARCH_CAP = 4_500

export const SEARCH_MASK =
  "places.id,places.displayName,places.formattedAddress,places.types"
export const DETAILS_MASK =
  "nationalPhoneNumber,internationalPhoneNumber,websiteUri,rating,userRatingCount,googleMapsUri,businessStatus"

// ── Which schools ────────────────────────────────────────────────────────────

export type GapLane = "CONTACTABLE" | "FB_PAGE" | "WEBSITE" | "MAP_ONLY"

interface LinkLike {
  primaryLinkUrl?: string | null
}
export interface GapInput {
  schoolPhone?: string | null
  principalContact?: string | null
  facebook?: LinkLike | null
  domainName?: LinkLike | null
}

const txt = (s: string | null | undefined): string => (s ?? "").trim()

/** Same buckets as scripts/crm/contact-gap.ts (which runs on import, so cannot be imported). */
export function gapLane(c: GapInput): GapLane {
  if (txt(c.schoolPhone) || txt(c.principalContact)) return "CONTACTABLE"
  const fb = txt(c.facebook?.primaryLinkUrl)
  if (/facebook\.com/i.test(fb) && !/facebook\.com\/groups\//i.test(fb))
    return "FB_PAGE"
  if (txt(c.domainName?.primaryLinkUrl)) return "WEBSITE"
  return "MAP_ONLY"
}

/** MAP_ONLY first (no other lane can reach them), then FB_PAGE. Anything else is not ours. */
export const LANE_RANK: Partial<Record<GapLane, number>> = {
  MAP_ONLY: 0,
  FB_PAGE: 1,
}

// ── Matching ─────────────────────────────────────────────────────────────────

export interface Candidate {
  id: string
  name: string
  address: string
  types: string[]
}

export interface MatchSchool {
  name: string
  /** ISO-2, e.g. "SD". */
  country: string
}

export type MatchDecision =
  | { accept: true; candidate: Candidate; similarity: number }
  | { accept: false; reason: string; similarity: number }

export const MIN_SIMILARITY = 0.6
/** A runner-up this close to the best makes the match a coin toss. */
export const AMBIGUITY_GAP = 0.15

/** Arabic letters folded so «الابداع» meets «الإبداع». */
const fold = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[ً-ْـ]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()

/** Words every school has: they carry no identity, so they never count toward a match. */
const GENERIC = new Set(
  [
    "مدرسه",
    "مدارس",
    "المدرسه",
    "school",
    "schools",
    "the",
    "of",
    "and",
    "و",
    "في",
    "academy",
    "اكاديميه",
    "الاكاديميه",
    "خاصه",
    "الخاصه",
    "private",
    "international",
    "الدوليه",
    "دوليه",
    "الاساسيه",
    "الثانويه",
    "للبنين",
    "للبنات",
    "بنين",
    "بنات",
    "basic",
    "primary",
    "secondary",
    "high",
    "kindergarten",
    "روضه",
    "الروضه",
  ].map(fold)
)

const stripAl = (t: string): string =>
  t.length > 3 && t.startsWith("ال") ? t.slice(2) : t

export function nameTokens(name: string): string[] {
  return [
    ...new Set(
      fold(name)
        .split(" ")
        .filter(Boolean)
        .filter((t) => !GENERIC.has(t))
        .map(stripAl)
        .filter((t) => t.length > 1)
    ),
  ]
}

function editDistance(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i])
  for (let j = 1; j <= b.length; j++) dp[0][j] = j
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      )
  return dp[a.length][b.length]
}

const sameToken = (a: string, b: string): boolean =>
  a === b || (a.length >= 5 && b.length >= 5 && editDistance(a, b) <= 1)

/**
 * Dice similarity over the distinguishing tokens, 0..1. Names in different
 * scripts share no tokens and score 0 — the search is asked in the school's own
 * language so this rarely bites, and when it does the answer is "reject".
 */
export function nameSimilarity(a: string, b: string): number {
  const ta = nameTokens(a)
  const tb = nameTokens(b)
  if (!ta.length || !tb.length) return 0
  const used = new Set<number>()
  let hit = 0
  for (const t of ta) {
    const j = tb.findIndex((u, i) => !used.has(i) && sameToken(t, u))
    if (j >= 0) {
      used.add(j)
      hit++
    }
  }
  return (2 * hit) / (ta.length + tb.length)
}

/** Is the name Latin or Arabic: picks the language the search is asked in. */
export const languageFor = (name: string): "ar" | "en" =>
  /[؀-ۿ]/.test(name) ? "ar" : "en"

const COUNTRY_NAMES: Record<string, string[]> = {
  SD: ["sudan", "السودان", "سودان"],
  SA: ["saudi", "السعودية", "السعوديه"],
  AE: ["united arab emirates", "uae", "الإمارات", "الامارات"],
  EG: ["egypt", "مصر"],
  QA: ["qatar", "قطر"],
  KW: ["kuwait", "الكويت"],
  BH: ["bahrain", "البحرين"],
  OM: ["oman", "عمان", "عُمان"],
  JO: ["jordan", "الأردن", "الاردن"],
  LB: ["lebanon", "لبنان"],
  TR: ["turkey", "türkiye", "turkiye", "تركيا"],
  GB: ["united kingdom", "uk", "england", "المملكة المتحدة"],
  KE: ["kenya", "كينيا"],
  UG: ["uganda", "أوغندا", "اوغندا"],
  ET: ["ethiopia", "إثيوبيا", "اثيوبيا"],
  TD: ["chad", "تشاد"],
  RW: ["rwanda", "رواندا"],
  SS: ["south sudan", "جنوب السودان"],
}

/** True only when the address names the school's country. Unknown country → false. */
export function sameCountry(address: string, iso: string): boolean {
  const names = COUNTRY_NAMES[(iso ?? "").toUpperCase()]
  if (!names) return false
  const a = address.toLowerCase()
  // "South Sudan" must not pass for Sudan.
  if (iso.toUpperCase() === "SD" && /south sudan|جنوب السودان/i.test(a))
    return false
  return names.some((n) => a.includes(n.toLowerCase()))
}

const SCHOOL_TYPES = new Set([
  "school",
  "primary_school",
  "secondary_school",
  "preschool",
  "kindergarten",
])
const SCHOOL_WORD =
  /مدرس|مدارس|روضة|روضه|أكاديمي|اكاديمي|school|academy|kindergarten|nursery|college/i

export function looksLikeSchool(c: Pick<Candidate, "name" | "types">): boolean {
  return c.types.some((t) => SCHOOL_TYPES.has(t)) || SCHOOL_WORD.test(c.name)
}

/**
 * Accept at most one candidate, or none. Rejects: no distinguishing name,
 * wrong country, not a school, weak name, or two candidates too close to call.
 */
export function matchCandidate(
  school: MatchSchool,
  candidates: readonly Candidate[]
): MatchDecision {
  if (!candidates.length)
    return { accept: false, reason: "no results", similarity: 0 }
  if (!nameTokens(school.name).length)
    return {
      accept: false,
      reason: "school name has no distinguishing word",
      similarity: 0,
    }

  const scored = candidates
    .map((c) => ({ c, s: nameSimilarity(school.name, c.name) }))
    .sort((x, y) => y.s - x.s)
  const best = scored[0]

  if (best.s < MIN_SIMILARITY)
    return { accept: false, reason: "name too different", similarity: best.s }
  if (!sameCountry(best.c.address, school.country))
    return { accept: false, reason: "not in the same country", similarity: best.s }
  if (!looksLikeSchool(best.c))
    return { accept: false, reason: "not a school", similarity: best.s }

  const rival = scored
    .slice(1)
    .find(
      (x) =>
        x.s >= MIN_SIMILARITY &&
        best.s - x.s < AMBIGUITY_GAP &&
        sameCountry(x.c.address, school.country)
    )
  if (rival)
    return { accept: false, reason: "ambiguous: two close candidates", similarity: best.s }

  return { accept: true, candidate: best.c, similarity: best.s }
}

// ── The hard cap ─────────────────────────────────────────────────────────────

export interface CapState {
  /** Place Details calls already logged this month. */
  detailsThisMonth: number
  /** Details calls already made in this run. */
  detailsThisRun: number
  /** --limit; 0 or absent = none. */
  limit?: number
  cap?: number
}

export interface CapVerdict {
  allowed: boolean
  /** Details calls still allowed right now (≥ 0). */
  left: number
  why?: "monthly cap" | "run limit"
}

export function capCheck(s: CapState): CapVerdict {
  const cap = s.cap ?? DETAILS_CAP
  const monthLeft = Math.max(0, cap - s.detailsThisMonth)
  const runLeft = s.limit && s.limit > 0 ? Math.max(0, s.limit - s.detailsThisRun) : Infinity
  const left = Math.min(monthLeft, runLeft)
  if (left > 0) return { allowed: true, left }
  return { allowed: false, left: 0, why: monthLeft === 0 ? "monthly cap" : "run limit" }
}

/** `2026-12` for the ledger file. UTC, so a run on the 1st is never ambiguous. */
export const monthKey = (d: Date = new Date()): string =>
  d.toISOString().slice(0, 7)

export type LedgerKind = "search" | "details" | "result" | "reject" | "applied"
export interface LedgerLine {
  at: string
  kind: LedgerKind
  companyId: string
  [k: string]: unknown
}

/** Lines of one kind in one month's ledger. */
export const countKind = (lines: readonly LedgerLine[], kind: LedgerKind): number =>
  lines.filter((l) => l.kind === kind).length

/**
 * Schools already looked up in ANY month are never looked up again: a search
 * that was rejected or found nothing counts too (it would be rejected again),
 * and so does a Details call whose reply never arrived (it may have billed).
 */
export function lookedUp(allMonths: readonly LedgerLine[]): Set<string> {
  return new Set(
    allMonths
      .filter((l) => l.kind === "details" || l.kind === "reject")
      .map((l) => l.companyId)
  )
}

// ── Phone ────────────────────────────────────────────────────────────────────

export interface PhoneClass {
  e164: string
  reach: "MOBILE" | "LANDLINE"
  /**
   * WhatsApp only when it is a mobile, the rule enrich-fb-about uses. Google
   * says nothing about WhatsApp, so a mobile is a candidate, not a proof.
   */
  whatsapp: boolean
}

type Normalizer = (
  raw: string,
  country: string
) => { e164: string | null; reach: "MOBILE" | "LANDLINE" | "NOT_DIALABLE" }

/** International form first (it carries its own country code), then national. */
export function classifyPhone(
  d: { internationalPhoneNumber?: string; nationalPhoneNumber?: string },
  country: string,
  normalize: Normalizer
): PhoneClass | null {
  const cc = (country ?? "").toUpperCase()
  for (const raw of [d.internationalPhoneNumber, d.nationalPhoneNumber]) {
    if (!raw?.trim()) continue
    const n = normalize(raw, cc)
    if (n.e164 && n.reach !== "NOT_DIALABLE")
      return { e164: n.e164, reach: n.reach, whatsapp: n.reach === "MOBILE" }
  }
  return null
}

// ── Fit-score term ───────────────────────────────────────────────────────────

/** Max points the Google signal can add to the fit score. */
export const GOOGLE_POINTS = 8

/**
 * Reviews say the school is alive and known: log-scaled count (up to 6; 1 review
 * ≈ 1, 9 ≈ 3, 99 ≈ 6) plus a small rating term (up to 2). The rating counts only
 * once three people have rated, so a single 5.0 earns nothing. Capped at 8.
 */
export function googleSignal(
  reviews: number | null | undefined,
  rating: number | null | undefined
): number {
  const n = Number(reviews)
  if (!Number.isFinite(n) || n <= 0) return 0
  const count = Math.min(6, Math.round(Math.log10(n + 1) * 3))
  const r = Number(rating)
  const stars = n >= 3 && Number.isFinite(r) ? (r >= 4 ? 2 : r >= 3.5 ? 1 : 0) : 0
  return Math.min(GOOGLE_POINTS, count + stars)
}
