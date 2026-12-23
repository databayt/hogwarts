/**
 * Waves — the pure half of the outreach learning loop (no fs, no network).
 *
 * A WAVE is one deliberate batch of first messages (`tick --wave=w1`). Each
 * school in it gets one opening-message VARIANT, and the wave ledger
 * (`scripts/crm/.data/waves/<wave>.json`, gitignored — it holds school
 * contacts and reply texts, and this repo is public) records what happened
 * to every message afterwards. The learner reads the ledgers; the next wave
 * reads the learner. Nothing here sends anything.
 *
 * Allocation is deliberately boring: with one active variant per lane every
 * school gets it; with more, ~80% get the incumbent (the best reply rate once
 * it has MIN_SAMPLE sends, else the oldest) and ~20% a challenger. The split
 * is a hash of the company id, so re-running a dry plan picks the same
 * variant for the same school.
 */

import { priceClause, type Personal } from "./personal"
import { schoolName } from "./school-name"

export type Lane = "whatsapp" | "email"

export interface VideoAsset {
  id: string
  url: string
  poster?: string
  seconds?: number
}

/** A row's rail: Sudan, the Gulf or Egypt. */
export type Market = "sd" | "gulf" | "eg"

export interface Variant {
  id: string
  lane: Lane
  lang: "ar" | "en"
  active: boolean
  /** Written for one country group (its price, its wording). Absent = any school. */
  market?: Market
  /** How the message opens, for comparing versions. */
  angle?: string
  parent: string | null
  createdAt: string
  hypothesis?: string
  /** Email only. May contain {school}. */
  subject?: string
  /** One array entry per line. Placeholders: {school}, {deck}, {video}, {price}, {line}. */
  body: string[]
  /** Overrides the registry's media.video for this variant (testing a film). */
  video?: VideoAsset
  /**
   * Which touch this template is for. Absent = 1 (the opener). A follow-up
   * variant (touch >= 2) is never drawn by `chooseVariant` — it is looked up
   * by `followUpVariant` for the school's opener's lane + language.
   */
  touch?: number
}

export type EventKind =
  | "delivered"
  /** WhatsApp line receipt: the recipient opened it. */
  | "read"
  /** WhatsApp line receipt: the line could not deliver it. */
  | "failed"
  | "bounced"
  | "complained"
  | "replied"
  | "auto_reply"
  | "opted_out"
  /** The loop queued/sent touch `touch` (its template). */
  | "touch"
  /** A person sent touch `touch` by hand (Machine `log --kind=sent`). */
  | "sent"
  /** The loop wrote a draft for touch `touch` (3+); a person sends it. */
  | "draft"
  /** Four touches, no reply: parked for DORMANT_DAYS. */
  | "dormant"
  | "paid"
  | "note"

export interface LedgerEvent {
  at: string
  kind: EventKind
  note?: string
  /** Touch number for touch / sent / draft events. */
  touch?: number
  /** Login of the person who logged it (Machine `log --by`). */
  by?: string
  /** The sales line's message id, when this touch went through it. */
  messageId?: string
  transport?: "line"
}

export interface LedgerRow {
  companyId: string
  name: string
  lane: Lane
  seg: string
  to: string
  variant: string
  /** whatsapp: when the card was queued (a human sends); email: when Resend accepted it. */
  at: string
  status: "sent" | "queued" | "failed"
  resendId?: string
  /** Sales line (hogwarts#597): the id its receipts are matched by. */
  messageId?: string
  transport?: "line"
  events: LedgerEvent[]
}

export interface WaveLedger {
  wave: string
  createdAt: string
  rows: LedgerRow[]
}

export interface VariantStats {
  sent: number
  delivered: number
  bounced: number
  replied: number
  optedOut: number
}

export const MIN_SAMPLE = 10
export const CHALLENGER_SHARE = 0.2

/** The film a variant carries: its own override, else the registry default. */
export function videoUrlOf(v: Variant, media?: { video?: VideoAsset }): string {
  return v.video?.url ?? media?.video?.url ?? ""
}

export function renderVariant(
  v: Variant,
  ctx: { school: string; deck: string; video?: string; phone?: string } & Personal
): { subject?: string; text: string } {
  const video = ctx.video ?? v.video?.url ?? ""
  const line = (ctx.line ?? "").trim()
  const price = priceClause(ctx.country, v.lang)
  // An empty line leaves no gap: it goes with the blank under it.
  const body = v.body.filter(
    (l, i) =>
      line || (l !== "{line}" && !(l === "" && v.body[i - 1] === "{line}"))
  )
  const fill = (s: string) =>
    s
      .replaceAll("{school}", schoolName(ctx.school, v.lang))
      .replaceAll("{deck}", ctx.deck)
      .replaceAll("{video}", video)
      // The signature's phone. Without one its separator goes too.
      .replace(ctx.phone ? /\{phone\}/g : /\{phone\}( · )?/g, () => ctx.phone ?? "")
      // A country with no price: the sentence goes with the space after it.
      .replace(price ? /\{price\}/g : /\{price\}\s*/g, () => price)
      // Last, so a line a person wrote is never read as a template.
      .replaceAll("{line}", () => line)
  return {
    subject: v.subject ? fill(v.subject) : undefined,
    text: body.map(fill).join("\n"),
  }
}

const has = (r: LedgerRow, k: EventKind) => r.events.some((e) => e.kind === k)

/** Per-variant counts across every ledger. A failed send is not a send. */
export function variantStats(ledgers: WaveLedger[]): Map<string, VariantStats> {
  const out = new Map<string, VariantStats>()
  for (const l of ledgers)
    for (const r of l.rows) {
      if (r.status === "failed") continue
      const s = out.get(r.variant) ?? {
        sent: 0,
        delivered: 0,
        bounced: 0,
        replied: 0,
        optedOut: 0,
      }
      s.sent++
      if (has(r, "delivered")) s.delivered++
      if (has(r, "bounced")) s.bounced++
      if (has(r, "replied")) s.replied++
      if (has(r, "opted_out")) s.optedOut++
      out.set(r.variant, s)
    }
  return out
}

/** Replies over messages that could have been read (bounces excluded). */
export function replyRate(s: VariantStats | undefined): number {
  if (!s) return 0
  const reached = s.sent - s.bounced
  return reached > 0 ? s.replied / reached : 0
}

/** Stable 0–99 bucket for a string (FNV-1a). */
export function bucket(key: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0) % 100
}

/** The incumbent: best reply rate among variants with MIN_SAMPLE sends, else the oldest. */
export function incumbentOf(
  candidates: Variant[],
  stats: Map<string, VariantStats>
): Variant {
  const proven = candidates.filter(
    (v) => (stats.get(v.id)?.sent ?? 0) >= MIN_SAMPLE
  )
  if (proven.length)
    return [...proven].sort(
      (a, b) => replyRate(stats.get(b.id)) - replyRate(stats.get(a.id))
    )[0]
  return [...candidates].sort((a, b) =>
    a.createdAt.localeCompare(b.createdAt)
  )[0]
}

/** The country group in a segment key: "sd-C" is "sd". */
export const marketOf = (seg: string): string => seg.split("-")[0]

export function chooseVariant(
  companyId: string,
  lane: Lane,
  variants: Variant[],
  stats: Map<string, VariantStats>,
  lang: "ar" | "en" = "ar",
  market?: string
): Variant {
  // Openers only: a follow-up template is never a first message. A text written
  // for one market (its price, its wording) never goes to a school of another.
  const openers = variants.filter(
    (v) => (v.touch ?? 1) === 1 && (!v.market || v.market === market)
  )
  let candidates = openers.filter(
    (v) => v.active && v.lane === lane && v.lang === lang
  )
  if (!candidates.length)
    candidates = openers.filter((v) => v.active && v.lane === lane)
  // A text written for this school's own country comes before the general one.
  const local = candidates.filter((v) => v.market)
  if (local.length) candidates = local
  if (!candidates.length)
    throw new Error(`no active variant for lane ${lane} — nothing to send`)
  if (candidates.length === 1) return candidates[0]
  const incumbent = incumbentOf(candidates, stats)
  const challengers = candidates.filter((v) => v.id !== incumbent.id)
  const b = bucket(companyId)
  if (b >= CHALLENGER_SHARE * 100) return incumbent
  return challengers[b % challengers.length]
}

/**
 * The active follow-up template for touch `touch` in a lane + language
 * (no fallback: an English opener was once followed up in Arabic). Null when none is registered —
 * the caller then does nothing rather than improvise a body.
 */
export function followUpVariant(
  variants: Variant[],
  lane: Lane,
  lang: "ar" | "en",
  touch: number
): Variant | null {
  const c = variants.filter(
    (v) => v.active && v.lane === lane && v.touch === touch
  )
  return c.find((v) => v.lang === lang) ?? null
}

const ARABIC = /[؀-ۿ]/
/** Latin letters spelling Arabic words: an Arabic-medium school, not a British one. */
const TRANSLIT =
  /\b(al|el|ahl\w*|ahsl\w*|madaris|madrasa\w*|madrasat|dar|nahda|manarat|rawdat?|riyadh?)\b|^al-/i
const INTERNATIONAL =
  /\b(international|american|british|english|canadian|australian|college|academy|IB)\b|\bschool of\b/i

/**
 * Which language the opener goes out in. An American school in Doha that
 * receives an Arabic cold email reads it as misaddressed; a Sudanese private
 * school that receives English reads it as foreign. So: rail `other` → en;
 * an Arabic-script name → ar; a Latin-script name that says it is
 * international/American/British/a college/an academy → en; a Latin-script
 * name in the Gulf → en unless it transliterates Arabic (Ahliyya, Al-,
 * Madaris…) — the dry run sent Arabic to St. Christopher's Bahrain; else ar.
 * A heuristic, and the ledger records the variant, so the learner can say
 * whether the guess cost replies.
 */
export function langFor(name: string, rail: string): "ar" | "en" {
  if (rail === "other") return "en"
  if (ARABIC.test(name)) return "ar"
  if (INTERNATIONAL.test(name)) return "en"
  return rail === "gulf" && !TRANSLIT.test(name) ? "en" : "ar"
}
