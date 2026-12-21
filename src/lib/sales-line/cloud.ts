// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import "server-only"

import { createHmac, timingSafeEqual } from "node:crypto"

import { db } from "@/lib/db"

import type { EvoMessage } from "./events"

/**
 * The sales line on Meta's official WhatsApp API (hogwarts#649). It answers
 * people who wrote to us and can do nothing else:
 *
 *  - every send looks up the chat's last inbound message and refuses when there
 *    is none in the last 24 hours, so a cold message cannot leave this file;
 *  - an opted-out chat gets one confirmation and never another word;
 *  - replies stop at the free monthly allowance instead of starting to cost;
 *  - the AI answers only when SALES_LINE_AI_OK=1, which waits for Meta's rule on
 *    AI agents to be confirmed. Until then a person gets the message.
 *
 * Off until all four META_WA_* values are set.
 */
const env = (k: string) => (process.env[k] ?? "").trim()

export const cloudConfig = () => {
  const c = {
    token: env("META_WA_TOKEN"),
    phoneId: env("META_WA_PHONE_ID"),
    appSecret: env("META_WA_APP_SECRET"),
    verifyToken: env("META_WA_VERIFY_TOKEN"),
  }
  return Object.values(c).every(Boolean) ? c : null
}
export const cloudReady = () => cloudConfig() !== null
export const agentMayAnswer = () => env("SALES_LINE_AI_OK") === "1"

const GRAPH = "https://graph.facebook.com/v27.0"
/** Meta's window is 24 h; ours closes 5 minutes early so a slow send cannot miss it. */
export const REPLY_WINDOW_MS = 24 * 3_600_000 - 5 * 60_000
/** Replies Meta gives each number free every month. We stop there. */
export const FREE_REPLIES_PER_MONTH = 1000
const MAX_TEXT = 4096

export type Refusal =
  | "closed"
  | "never_wrote"
  | "window"
  | "opted_out"
  | "limit"

export class ReplyRefusedError extends Error {
  constructor(readonly reason: Refusal) {
    super(`reply refused: ${reason}`)
  }
}

export const monthStart = (now: Date) =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))

export const repliesThisMonth = (now = new Date()) =>
  db.salesMessage.count({
    where: {
      direction: "out",
      status: { not: "failed" },
      createdAt: { gte: monthStart(now) },
    },
  })

/** Why this chat may not be written to right now; null when it may. */
export async function replyBlocked(
  chatId: string,
  now = new Date(),
  opts: { stopConfirm?: boolean } = {}
): Promise<Refusal | null> {
  if (!cloudReady()) return "closed"
  const chat = await db.salesChat.findUnique({
    where: { id: chatId },
    select: { optedOut: true },
  })
  if (!chat) return "never_wrote"
  if (chat.optedOut && !opts.stopConfirm) return "opted_out"
  const last = await db.salesMessage.findFirst({
    where: { chatId, direction: "in" },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  })
  if (!last) return "never_wrote"
  if (now.getTime() - last.createdAt.getTime() >= REPLY_WINDOW_MS)
    return "window"
  if ((await repliesThisMonth(now)) >= FREE_REPLIES_PER_MONTH) return "limit"
  return null
}

/** The only way out: one text to someone who wrote in the last 24 hours. */
export async function sendReply(
  chat: { id: string; phone: string },
  text: string,
  opts: { stopConfirm?: boolean; now?: Date } = {}
): Promise<{ id: string }> {
  const blocked = await replyBlocked(chat.id, opts.now, opts)
  if (blocked) throw new ReplyRefusedError(blocked)
  const { token, phoneId } = cloudConfig()!
  const res = await fetch(`${GRAPH}/${encodeURIComponent(phoneId)}/messages`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: chat.phone,
      type: "text",
      text: { preview_url: false, body: text.slice(0, MAX_TEXT) },
    }),
    signal: AbortSignal.timeout(15_000),
  })
  const body = (await res.json().catch(() => null)) as {
    messages?: { id?: string }[]
    error?: { code?: number }
  } | null
  const id = body?.messages?.[0]?.id
  if (!res.ok || !id)
    // Meta's text can echo the number: only the codes reach the log.
    throw new Error(`whatsapp cloud ${res.status} code ${body?.error?.code}`)
  return { id }
}

/** Meta signs the raw bytes with the app secret; anything else is not Meta. */
export function signatureOk(raw: Buffer, header: string | null): boolean {
  const c = cloudConfig()
  if (!c || !header?.startsWith("sha256=")) return false
  const got = Buffer.from(header.slice(7), "hex")
  const want = createHmac("sha256", c.appSecret).update(raw).digest()
  return got.length === want.length && timingSafeEqual(got, want)
}

type CloudMessage = {
  id?: string
  from?: string
  from_user_id?: string
  group_id?: string
  timestamp?: string
  type?: string
  text?: { body?: string }
  button?: { text?: string }
  interactive?: Record<string, { title?: string } | string | undefined>
  image?: { caption?: string }
  video?: { caption?: string }
  document?: { caption?: string }
}
type CloudValue = {
  metadata?: { phone_number_id?: string }
  messages?: CloudMessage[]
  statuses?: { id?: string; status?: string }[]
}

const wordsOf = (m: CloudMessage): string => {
  const pick = m.interactive?.button_reply ?? m.interactive?.list_reply
  return (
    m.text?.body ??
    m.button?.text ??
    (typeof pick === "object" ? pick.title : undefined) ??
    m.image?.caption ??
    m.video?.caption ??
    m.document?.caption ??
    ""
  )
}

/** Not something a person said to us: a reaction, a system notice, a group. */
const SILENT = new Set(["reaction", "system"])

/**
 * Meta's delivery as the events the line already understands. Someone who hides
 * their number arrives with a user id only, which reads as a hidden number.
 */
export function eventsFromCloud(payload: unknown): {
  messages: EvoMessage[]
  updates: { keyId: string; status: string }[]
} {
  const ours = cloudConfig()?.phoneId
  const p = payload as {
    object?: string
    entry?: { changes?: { field?: string; value?: CloudValue }[] }[]
  } | null
  const messages: EvoMessage[] = []
  const updates: { keyId: string; status: string }[] = []
  if (!ours || p?.object !== "whatsapp_business_account")
    return { messages, updates }
  for (const change of (p.entry ?? []).flatMap((e) => e.changes ?? [])) {
    const v = change.value
    if (change.field !== "messages" || v?.metadata?.phone_number_id !== ours)
      continue
    for (const s of v.statuses ?? [])
      if (s.id && s.status) updates.push({ keyId: s.id, status: s.status })
    for (const m of v.messages ?? []) {
      if (!m.id || m.group_id || SILENT.has(m.type ?? "")) continue
      const jid = m.from
        ? `${m.from}@s.whatsapp.net`
        : m.from_user_id
          ? `${m.from_user_id}@lid`
          : null
      if (!jid) continue
      messages.push({
        key: { id: m.id, fromMe: false, remoteJid: jid },
        message: { conversation: wordsOf(m) },
        messageTimestamp: m.timestamp,
      })
    }
  }
  return { messages, updates }
}

/**
 * When the person wrote. Meta retries a delivery for up to 7 days, so a late one
 * must not open a new 24-hour window; a fresh one keeps our own clock, whose
 * finer steps order a burst.
 */
export function wroteAt(m: EvoMessage, now: Date): Date {
  const t = Number(m.messageTimestamp) * 1000
  return Number.isFinite(t) && t > 0 && now.getTime() - t > 120_000
    ? new Date(t)
    : now
}
