// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import "server-only"

import { db } from "@/lib/db"
import { wroteAt } from "@/lib/sales-line/cloud"
import {
  ATTACHMENT_TEXT,
  mapStatus,
  messagesOf,
  messageText,
  statusUpdatesOf,
  type EvoMessage,
} from "@/lib/sales-line/events"
import { postSalesCard } from "@/lib/sales-line/notify"
import { isDirectJid, resolveAddresses } from "@/lib/sales-line/phone"
import {
  applyStatus,
  createInboundChat,
  findChatByAddress,
  newestInbound,
  recordInbound,
  recordOut,
} from "@/lib/sales-line/store"

import { answerChat, type AnswerDeps } from "./answer"
import {
  BURST_QUIET_MS,
  burstQuietLeft,
  fromMeIsHuman,
  isStop,
  ownsBurst,
} from "./steps-pure"

export interface InboundDeps extends AnswerDeps {
  /** Our own echo can arrive before sendText returns and its id is recorded. */
  fromMeWaitMs?: number
  now?: () => Date
  /** The number belongs to the company alone (the official line): a stranger who writes is a lead. */
  dedicated?: boolean
  /** Date a message by when it was written, not by when it reached us. */
  trustTimestamp?: boolean
}

/**
 * The line can sit on a person's own WhatsApp (12-11: Abdout's number). Then a
 * stranger, a friend or the family is not a lead: only chats the line opened
 * (a school we wrote to) are answered or recorded. SALES_LINE_ANSWER_UNKNOWN=1
 * turns a dedicated company number back into an inbound-lead line.
 */
export const answersUnknown = () =>
  (process.env.SALES_LINE_ANSWER_UNKNOWN ?? "").trim() === "1"

const realSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/** A message someone typed on the phone itself: the agent steps out of that chat. */
async function handleFromMe(m: EvoMessage, deps: InboundDeps) {
  const key = m.key!
  const sleep = deps.sleep ?? realSleep
  await sleep(deps.fromMeWaitMs ?? 8_000)
  const ours = await db.salesMessage.findUnique({
    where: { evolutionId: key.id! },
    select: { id: true },
  })
  const { phone, lid } = resolveAddresses(key)
  if (!fromMeIsHuman(!!ours)) {
    // Our own echo: when it carries both addresses, learn the @lid now, so the
    // recipient's reply from a lid-only address finds this chat.
    if (phone && lid) await findChatByAddress(phone, lid).catch(() => null)
    return
  }
  let chat = await findChatByAddress(phone, lid)
  // A personal chat typed on the phone is none of the line's business.
  if (!chat && !answersUnknown()) return
  if (!chat && phone) chat = await createInboundChat(phone, lid, "human")
  if (!chat) return
  const text = messageText(m.message) || ATTACHMENT_TEXT
  await recordOut({
    chatId: chat.id,
    evolutionId: key.id!,
    text,
    by: "human",
    at: new Date(),
  })
  if (chat.mode !== "human")
    await db.salesChat.update({
      where: { id: chat.id },
      data: { mode: "human" },
    })
}

/**
 * One inbound line: store it once, then wait until the chat has been quiet
 * BURST_QUIET_MS and answer everything in ONE turn. STOP never waits. Only the
 * run whose line is still the newest answers; a claim (answer.ts) keeps the
 * webhook and the sweep from both answering.
 */
async function handleInbound(m: EvoMessage, deps: InboundDeps) {
  const key = m.key!
  const sleep = deps.sleep ?? realSleep
  const now = deps.now ?? (() => new Date())
  const { phone, lid } = resolveAddresses(key)
  let chat = await findChatByAddress(phone, lid)
  // Not a school the line wrote to: on a personal number, leave it alone.
  if (!chat && !deps.dedicated && !answersUnknown()) return
  if (!chat) {
    if (!phone) {
      // A hidden number we have never seen: nothing to answer to; a person looks.
      await postSalesCard(
        `📵 Someone with a hidden number wrote to the sales line — reply from the phone:\n> ${(messageText(m.message) || ATTACHMENT_TEXT).slice(0, 400)}`
      )
      return
    }
    // An unknown number is an inbound lead: a chat with no company, still answered.
    chat = await createInboundChat(phone, lid)
  }
  const text = messageText(m.message) || ATTACHMENT_TEXT
  const stored = await recordInbound({
    chatId: chat.id,
    evolutionId: key.id!,
    text,
    at: deps.trustTimestamp ? wroteAt(m, now()) : now(),
  })
  if (!stored) return // a redelivery

  if (!isStop(text)) {
    for (;;) {
      const newest = await newestInbound(chat.id)
      if (!ownsBurst(key.id!, newest?.evolutionId)) return // a newer line owns the burst
      const left = burstQuietLeft(
        [{ id: key.id!, text, arrivedAt: newest!.createdAt }],
        now(),
        BURST_QUIET_MS
      )
      if (left <= 0) break
      await sleep(left + 250)
    }
  }
  await answerChat(chat.id, deps)
}

/** Everything one webhook delivery asks for: receipts, our phone's typing, inbound lines. */
export async function handleDelivery(payload: unknown, deps: InboundDeps = {}) {
  for (const u of statusUpdatesOf(payload))
    await applyStatus(u.id, u.status).catch((err) =>
      console.error("[sales-line] status", (err as Error).message)
    )
  for (const m of messagesOf(payload)) {
    const key = m.key
    if (!key?.id || !isDirectJid(key.remoteJid)) continue
    try {
      if (key.fromMe) await handleFromMe(m, deps)
      else await handleInbound(m, deps)
    } catch (err) {
      console.error("[sales-line] hook", (err as Error).message)
    }
  }
}

/** One delivery from Meta's official API, already checked and translated. */
export async function handleCloudDelivery(
  events: {
    messages: EvoMessage[]
    updates: { keyId: string; status: string }[]
  },
  deps: InboundDeps = {}
) {
  for (const u of events.updates) {
    const status = mapStatus(u.status)
    if (status)
      await applyStatus(u.keyId, status).catch((err) =>
        console.error("[sales-line] status", (err as Error).message)
      )
  }
  const official = { ...deps, dedicated: true, trustTimestamp: true }
  await Promise.all(
    events.messages.map((m) =>
      handleInbound(m, official).catch((err) =>
        console.error("[sales-line] cloud", (err as Error).message)
      )
    )
  )
}
