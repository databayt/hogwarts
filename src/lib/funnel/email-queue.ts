/**
 * The email queue — pure half (no fs, no network, no clock but `now`).
 *
 * One queue a person reads and edits before anything leaves (hogwarts#688):
 *
 *  - databayt  rows of its own: one email to one business, words and all. The
 *              approval is the hash of the exact subject and body, so a row
 *              changed any other way than by a person's save never leaves.
 *  - hogwarts  the school lane keeps its waves and approved texts; a person's
 *              edit is an override for ONE school and ONE touch on top of them.
 *
 * Both brands leave from one domain, so the day's limit and the gap are counted
 * over both (`others`), from kun's claims.
 */
import { createHash } from "node:crypto"

import { gapAfter, isQuiet, type ClockConfig } from "./clock"
import { DOMAIN_CAP, EMAIL_GAP_MS, emailBrake, INBOX_FRESH_MS } from "./email-clock"
import { localClock } from "./send-gate"
import type { LedgerRow } from "./waves"

export const MAX_SUBJECT = 150
export const MAX_EMAIL_BODY = 4000
/** First emails a day for Databayt; the rest of the domain's day is the schools'. */
export const BUSINESS_CAP = 1
/** Every claim of the Databayt lane in kun carries a wave id that starts so. */
export const BUSINESS_WAVE = "db1"

export type QueueStatus = "queued" | "held" | "sent" | "failed" | "bounced" | "replied" | "opted_out"

export interface BusinessRow {
  /** The card's id in the Databayt CRM. */
  id: string
  name: string
  to: string
  city: string
  finding: string
  subject: string
  body: string
  status: QueueStatus
  edited: boolean
  approved: { by: string; at: string; hash: string }
  sentAt: string | null
  note: string
}
export interface BusinessQueue {
  version: 1
  /** A person looked at what stopped the lane: only later sends count for the brake. */
  clearedAt: string | null
  rows: BusinessRow[]
}
export const emptyQueue = (): BusinessQueue => ({ version: 1, clearedAt: null, rows: [] })

/** A person's words, or a hold, for one school. */
export interface Override {
  touch: number
  subject?: string
  body?: string
  held?: boolean
  by: string
  at: string
}
export type Overrides = Record<string, Override>

export const textHash = (subject: string, body: string): string =>
  createHash("sha256").update(JSON.stringify([subject, body])).digest("hex")

/** The words as they may be saved, or a throw a person can read. */
export function cleanText(subject: string, body: string): { subject: string; body: string } {
  const s = subject.trim()
  const b = body.replace(/\r\n?/g, "\n").trim()
  if (!s) throw new Error("the subject is empty")
  if (/[\r\n]/.test(s)) throw new Error("the subject is one line only")
  if (s.length > MAX_SUBJECT) throw new Error(`the subject is over ${MAX_SUBJECT} characters`)
  if (!b) throw new Error("the message is empty")
  if (b.length > MAX_EMAIL_BODY) throw new Error(`the message is over ${MAX_EMAIL_BODY} characters`)
  const blank = `${s}\n${b}`.match(/\{[a-z]+\}/i)?.[0]
  if (blank) throw new Error(`${blank} is not filled in: write the words themselves`)
  return { subject: s, body: b }
}

/** The override that applies to this school's touch, words or hold. */
export const overrideFor = (o: Overrides, id: string, touch: number): Override | null =>
  o[id]?.touch === touch ? o[id] : null

export const isHeldBy = (o: Overrides, id: string, touch: number): boolean => overrideFor(o, id, touch)?.held === true

/** The approved text, or the person's own words for this school. */
export function withOverride<T extends { subject?: string; text: string }>(m: T, o: Override | null): T {
  return o?.body ? { ...m, subject: o.subject ?? m.subject, text: o.body } : m
}

export const nextBusiness = (q: BusinessQueue): BusinessRow | null => q.rows.find((r) => r.status === "queued") ?? null

const row = (q: BusinessQueue, id: string): BusinessRow => {
  const r = q.rows.find((x) => x.id === id)
  if (!r) throw new Error("this email is no longer in the queue")
  return r
}
const waiting = (r: BusinessRow) => {
  if (r.status !== "queued" && r.status !== "held") throw new Error("this email has already left")
}
const replace = (q: BusinessQueue, r: BusinessRow): BusinessQueue => ({ ...q, rows: q.rows.map((x) => (x.id === r.id ? r : x)) })

export function saveBusiness(q: BusinessQueue, id: string, subject: string, body: string, by: string, now: Date): BusinessQueue {
  const r = row(q, id)
  waiting(r)
  const t = cleanText(subject, body)
  return replace(q, { ...r, ...t, edited: true, approved: { by, at: now.toISOString(), hash: textHash(t.subject, t.body) } })
}
export function holdBusiness(q: BusinessQueue, id: string, held: boolean): BusinessQueue {
  const r = row(q, id)
  waiting(r)
  return replace(q, { ...r, status: held ? "held" : "queued" })
}
export function topBusiness(q: BusinessQueue, id: string): BusinessQueue {
  const r = row(q, id)
  waiting(r)
  return { ...q, rows: [{ ...r, status: "queued" }, ...q.rows.filter((x) => x.id !== id)] }
}

/** The same shape the schools' brake reads. */
export const businessLedger = (q: BusinessQueue): LedgerRow[] =>
  q.rows
    .filter((r) => r.sentAt)
    .map((r) => ({
      companyId: r.id,
      name: "",
      lane: "email",
      seg: "databayt",
      to: "",
      variant: BUSINESS_WAVE,
      at: r.sentAt!,
      status: r.status === "failed" ? "failed" : "sent",
      events: [
        { at: r.sentAt!, kind: "touch", touch: 1 },
        ...(r.status === "bounced" ? [{ at: r.sentAt!, kind: "bounced" as const }] : []),
      ],
    }))

export interface SharedSend {
  wave: string
  lane: string
  claimedAt: string
}
/** When the emails of one brand were claimed, ms. A claim that failed counts: the server saw it. */
export const sendTimes = (sends: SharedSend[], brand: "databayt" | "all"): number[] =>
  sends
    .filter((s) => s.lane === "email" && (brand === "all" || s.wave === BUSINESS_WAVE))
    .map((s) => Date.parse(s.claimedAt))
    .filter(Number.isFinite)

export const countDay = (times: number[], now: Date, tz: string): number => {
  const today = localClock(now, tz).date
  return times.filter((ms) => localClock(new Date(ms), tz).date === today).length
}

export type BusinessStep = { do: "wait"; why: string; needsPerson?: boolean } | { do: "send"; id: string }

/** One run decides one thing: the same guards as the school clock, over the whole domain's day. */
export function businessStep(i: {
  now: Date
  tz: string
  config: ClockConfig | null
  paused: boolean
  inboxReadAt: number | null
  /** kun's claims of the last days, every brand; null when kun could not be read. */
  sends: SharedSend[] | null
  queue: BusinessQueue
}): BusinessStep {
  if (i.paused) return { do: "wait", why: "sending is paused on this Mac" }
  if (!i.config) return { do: "wait", why: "the loop settings could not be read" }
  if (!i.config.on) return { do: "wait", why: "email is switched off for databayt in the loop settings" }
  if (!i.sends) return { do: "wait", why: "today's sends could not be read from kun" }
  const brake = emailBrake(businessLedger(i.queue), i.queue.clearedAt)
  if (brake) return { do: "wait", why: `${brake}: look before more go out`, needsPerson: true }
  if (isQuiet(i.now, i.config, i.tz)) return { do: "wait", why: `quiet hours (${i.config.quietStart}–${i.config.quietEnd} ${i.tz})` }
  const all = sendTimes(i.sends, "all")
  const cap = Math.min(i.config.dailyCap, DOMAIN_CAP)
  if (countDay(sendTimes(i.sends, "databayt"), i.now, i.tz) >= Math.min(BUSINESS_CAP, cap)) return { do: "wait", why: `today's email has gone out (${BUSINESS_CAP} a day)` }
  const n = countDay(all, i.now, i.tz)
  if (n >= cap) return { do: "wait", why: `daily cap reached (${n}/${cap})` }
  const last = all.length ? Math.max(...all) : null
  if (last !== null && i.now.getTime() < last + EMAIL_GAP_MS + gapAfter(last)) return { do: "wait", why: "the gap since the last email" }
  if (i.inboxReadAt === null || i.now.getTime() - i.inboxReadAt > INBOX_FRESH_MS) return { do: "wait", why: "replies have not been read in the last 2 hours" }
  const next = nextBusiness(i.queue)
  if (!next) return { do: "wait", why: "the queue is empty", needsPerson: true }
  if (textHash(next.subject, next.body) !== next.approved.hash) return { do: "wait", why: "the next email's words changed after they were approved", needsPerson: true }
  return { do: "send", id: next.id }
}

// ── Filling the queue ───────────────────────────────────────────────────────

export interface PacketDraft {
  name: string
  finding: string
  to: string
  text: string
}
/** The drafts of a weekly packet (kun jobs/packets/sales/<date>-<city>.md). */
export const parsePacket = (md: string): PacketDraft[] =>
  [...md.matchAll(/^### (.+?) — \S+ · (\S+)\n\nTo: (.+)\n\n> (.+)$/gm)].map((m) => ({
    name: m[1].trim(),
    finding: m[2],
    to: m[3].trim().toLowerCase(),
    text: m[4].trim(),
  }))

/** Findings that stay true until the email leaves: "your site is down" may be false by then. */
const LASTING = new Set(["NO_WEBSITE", "SOCIAL_ONLY"])

/** One address, one business; Gmail only, because its server says whether a mailbox exists. */
export function safeDrafts(all: PacketDraft[], taken: ReadonlySet<string>): PacketDraft[] {
  const seen = new Map<string, number>()
  for (const d of all) seen.set(d.to, (seen.get(d.to) ?? 0) + 1)
  return all.filter((d) => LASTING.has(d.finding) && /^[a-z0-9._+-]+@gmail\.com$/.test(d.to) && seen.get(d.to) === 1 && !taken.has(d.to))
}

/** The packet's one paragraph as an email: greeting, the message, the ask, who we are, the way out. */
export function businessEmail(d: PacketDraft): { subject: string; body: string } {
  const ar = /[\u0600-\u06FF]/.test(d.text)
  const paras = ar
    ? d.text.replace("السلام عليكم، ", "السلام عليكم،\n\n").replace(/ (هل تودون)/, "\n\n$1")
    : d.text.replace(/^(Hello .+? team,) /, "$1\n\n").replace(/ (Would you like)/, "\n\n$1")
  const end = ar
    ? "عثمان\nداتابايت · databayt.org\n\nإن لم يناسبكم الأمر، اكتبوا «إيقاف» ولن نراسلكم مرة أخرى."
    : 'Osman\nDatabayt · databayt.org\n\nNot for you? Reply "stop" and we will not write again.'
  return { subject: ar ? `موقع ${d.name}` : `A website for ${d.name}`, body: `${paras}\n\n${end}` }
}

/** The screen knows five states; an answer is a sent email with a note. Anything else a row may say is shown as it is known. */
export function screenStatus(status: string, note: string): { status: "queued" | "held" | "sent" | "failed" | "bounced"; note: string } {
  if (status === "queued" || status === "held" || status === "failed" || status === "bounced") return { status, note }
  if (status === "replied") return { status: "sent", note: note || "They replied: read it in the sales inbox." }
  if (status === "opted_out") return { status: "sent", note: note || "They asked us to stop: nothing more goes to them." }
  return { status: "sent", note }
}
