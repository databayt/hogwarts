// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

/**
 * Door helpers with no I/O (hogwarts#660/#661). A "door" is the named way a
 * person reached us: a WhatsApp link, a button, a post. Everything here is
 * edge-safe, so the proxy, the route and the actions share one rule set.
 */

export const DOOR_MAX = 40
export const UNKNOWN_DOOR = "unknown"
export const FIRST_TOUCH_COOKIE = "bq_door"
export const FIRST_TOUCH_DAYS = 30

export type DoorChannel = "whatsapp" | "form" | "chat" | "signup" | "email"
export type DoorKind = "click" | "lead"
export type DoorStage = "none" | "trial" | "paid"

const DOOR_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** A door name: lowercase slug (letters, digits, single hyphens), max 40. Else null. */
export function normalizeDoor(raw: unknown): string | null {
  if (typeof raw !== "string") return null
  const d = raw.trim().toLowerCase()
  if (!d || d.length > DOOR_MAX || !DOOR_RE.test(d)) return null
  return d
}

/** The door, or "unknown" when the name is missing or bad. */
export function doorOrUnknown(raw: unknown): string {
  return normalizeDoor(raw) ?? UNKNOWN_DOOR
}

// No 0/O/1/I/L: the code is read back out of a WhatsApp message by a person.
const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"
export const CODE_LENGTH = 6

/** A short code. `bytes` is injectable for tests; default is crypto-random. */
export function shortCode(
  bytes: Uint8Array = crypto.getRandomValues(new Uint8Array(CODE_LENGTH))
): string {
  let out = ""
  for (let i = 0; i < CODE_LENGTH; i++) {
    out += CODE_ALPHABET[(bytes[i] ?? 0) % CODE_ALPHABET.length]
  }
  return out
}

const CODE_RE = new RegExp(`^[${CODE_ALPHABET}]{${CODE_LENGTH}}$`)
export const isShortCode = (s: unknown): s is string =>
  typeof s === "string" && CODE_RE.test(s)

// ── first touch ───────────────────────────────────────────────────────────

export interface FirstTouch {
  door?: string
  source?: string
  medium?: string
  campaign?: string
}

const TAG_MAX = 60
const TAG_RE = /^[\p{L}\p{N}._~+-]+$/u

/** A utm value kept only when short and made of plain characters. */
export function cleanTag(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined
  const v = raw.trim().toLowerCase()
  return v && v.length <= TAG_MAX && TAG_RE.test(v) ? v : undefined
}

function compact(t: FirstTouch): FirstTouch | null {
  const out: FirstTouch = {}
  if (t.door) out.door = t.door
  if (t.source) out.source = t.source
  if (t.medium) out.medium = t.medium
  if (t.campaign) out.campaign = t.campaign
  return Object.keys(out).length ? out : null
}

/**
 * The first-touch tags a URL carries: `?door=` and the social tags
 * `utm_source`, `utm_medium`, `utm_campaign`. With utm tags but no door, the
 * door is derived as `<source>[-<campaign>]` so a post is still one door.
 */
export function firstTouchFromParams(
  p: Pick<URLSearchParams, "get">
): FirstTouch | null {
  const source = cleanTag(p.get("utm_source"))
  const medium = cleanTag(p.get("utm_medium"))
  const campaign = cleanTag(p.get("utm_campaign"))
  let door = normalizeDoor(p.get("door"))
  if (!door && source) {
    door = normalizeDoor(campaign ? `${source}-${campaign}` : source) ?? null
  }
  return compact({ door: door ?? undefined, source, medium, campaign })
}

/** Cookie value: door + utm only, nothing else. */
export function serializeFirstTouch(t: FirstTouch): string {
  return encodeURIComponent(
    JSON.stringify({ d: t.door, s: t.source, m: t.medium, c: t.campaign })
  )
}

/** Read a cookie value back, re-validating every field (it is client-held). */
export function parseFirstTouch(
  raw: string | undefined | null
): FirstTouch | null {
  if (!raw || raw.length > 400) return null
  try {
    const o = JSON.parse(decodeURIComponent(raw)) as Record<string, unknown>
    if (!o || typeof o !== "object") return null
    return compact({
      door: normalizeDoor(o.d) ?? undefined,
      source: cleanTag(o.s),
      medium: cleanTag(o.m),
      campaign: cleanTag(o.c),
    })
  } catch {
    return null
  }
}

/**
 * Merge the stored first touch with the surface that is recording the lead.
 * The stored (first) door wins because it is how the person arrived; the
 * explicit surface door is the fallback and is kept as the page. UTM tags
 * come from the first touch only: a later visit never overwrites them.
 */
export function mergeAttribution(args: {
  first?: FirstTouch | null
  door?: string | null
  page?: string | null
}): {
  door: string
  source?: string
  medium?: string
  campaign?: string
  page?: string
} {
  const first = args.first ?? {}
  const explicit = normalizeDoor(args.door)
  return {
    door: first.door ?? explicit ?? UNKNOWN_DOOR,
    source: first.source,
    medium: first.medium,
    campaign: first.campaign,
    page: args.page?.slice(0, 120) || explicit || undefined,
  }
}

// ── click filtering ───────────────────────────────────────────────────────

const BOT_RE =
  /bot|crawl|spider|slurp|preview|facebookexternalhit|^whatsapp\/|telegram|slack|discord|skype|embedly|curl|wget|python|java\/|go-http|headless|lighthouse|pingdom|uptime|monitor|okhttp|axios|node-fetch|undici/i

/** True for crawlers, link unfurlers, prefetches and empty user agents. */
export function isBotOrPrefetch(
  h: Pick<Headers, "get">,
  method = "GET"
): boolean {
  if (method === "HEAD") return true
  const ua = h.get("user-agent")?.trim() ?? ""
  if (!ua || BOT_RE.test(ua)) return true
  const purpose = (
    h.get("sec-purpose") ??
    h.get("purpose") ??
    h.get("x-purpose") ??
    ""
  ).toLowerCase()
  return (
    /prefetch|prerender|preview/.test(purpose) || h.get("x-moz") === "prefetch"
  )
}

// ── greeting ──────────────────────────────────────────────────────────────

export type DoorLang = "ar" | "en"

/** The prefilled first message, in the page language, carrying the code. */
export function greeting(lang: DoorLang, code: string): string {
  return lang === "ar"
    ? `مرحبًا، أريد معرفة المزيد عن منصة بالقلم لمدرستي. (الرمز: ${code})`
    : `Hello, I'd like to learn more about balqalam for my school. (code: ${code})`
}

/** The only place a /wa visitor is sent: a fixed host, digits, encoded text. */
export function waLink(number: string, text: string): string {
  return `https://wa.me/${number}?text=${encodeURIComponent(text)}`
}

// ── summary ───────────────────────────────────────────────────────────────

export interface DoorRow {
  id: string
  door: string
  kind: string
  createdAt: Date
  firstAnsweredAt: Date | null
  stage: string
  companyId?: string | null
}

export interface DoorWeek {
  door: string
  /** Monday of the week, UTC, YYYY-MM-DD. */
  week: string
  clicks: number
  leads: number
  answered: number
  notAnswered: number
  /** Leads that reached a trial or beyond. */
  trials: number
  paid: number
}

/** Monday 00:00 UTC of the week holding `d`, as YYYY-MM-DD. */
export function weekStart(d: Date): string {
  const t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())
  const dow = (new Date(t).getUTCDay() + 6) % 7
  return new Date(t - dow * 86400000).toISOString().slice(0, 10)
}

/** Per door per week, newest week first, then door name. */
export function summarizeDoors(rows: DoorRow[]): DoorWeek[] {
  const map = new Map<string, DoorWeek>()
  for (const r of rows) {
    const week = weekStart(r.createdAt)
    const key = `${week}|${r.door}`
    let w = map.get(key)
    if (!w) {
      w = {
        door: r.door,
        week,
        clicks: 0,
        leads: 0,
        answered: 0,
        notAnswered: 0,
        trials: 0,
        paid: 0,
      }
      map.set(key, w)
    }
    if (r.kind === "click") {
      w.clicks++
      continue
    }
    w.leads++
    if (r.firstAnsweredAt) w.answered++
    else w.notAnswered++
    if (r.stage === "trial" || r.stage === "paid") w.trials++
    if (r.stage === "paid") w.paid++
  }
  return [...map.values()].sort(
    (a, b) => b.week.localeCompare(a.week) || a.door.localeCompare(b.door)
  )
}

export interface OpenLead {
  id: string
  door: string
  ageMinutes: number
  /** The CRM company, when the lead is linked to one. */
  companyId?: string
}

/** Unanswered leads as id, door and age only, oldest first. */
export function openLeads(rows: DoorRow[], now: Date): OpenLead[] {
  return rows
    .filter((r) => r.kind === "lead" && !r.firstAnsweredAt)
    .map((r) => ({
      id: r.id,
      door: r.door,
      ageMinutes: Math.max(
        0,
        Math.floor((now.getTime() - r.createdAt.getTime()) / 60000)
      ),
      ...(r.companyId ? { companyId: r.companyId } : {}),
    }))
    .sort((a, b) => b.ageMinutes - a.ageMinutes)
}

// ── the alert for a lead nobody answered (hogwarts#662) ───────────────────

/** Working hours in Sudan (UTC+2, no summer time): Sunday to Thursday, 9 to 17. */
const WORK = { offsetMin: 120, from: 9 * 60, to: 17 * 60 }
const MIN = 60_000
const DAY = 86_400_000

/** Working minutes between two moments. */
export function workingMinutes(from: Date, to: Date): number {
  const a = from.getTime() + WORK.offsetMin * MIN
  const b = to.getTime() + WORK.offsetMin * MIN
  let total = 0
  for (let day = Math.floor(a / DAY) * DAY; day < b; day += DAY) {
    if (new Date(day).getUTCDay() > 4) continue // Friday, Saturday
    const start = Math.max(a, day + WORK.from * MIN)
    const end = Math.min(b, day + WORK.to * MIN)
    if (end > start) total += end - start
  }
  return Math.floor(total / MIN)
}

export const isWorkingTime = (now: Date): boolean =>
  workingMinutes(new Date(now.getTime() - MIN), now) > 0

export const ALERT_AFTER_MIN = 60

/** Leads to tell a person about now: over one working hour old, told once each, never at night. */
export function dueAlerts(
  open: OpenLead[],
  told: readonly string[],
  now: Date
): OpenLead[] {
  if (!isWorkingTime(now)) return []
  const seen = new Set(told)
  return open.filter(
    (l) =>
      !seen.has(l.id) &&
      workingMinutes(new Date(now.getTime() - l.ageMinutes * MIN), now) >
        ALERT_AFTER_MIN
  )
}
