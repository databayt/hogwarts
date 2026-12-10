// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import "server-only"

import type { Prisma, SalesChat, SalesLine, SalesMessage } from "@prisma/client"

import { db } from "@/lib/db"

import { startOfZonedDay } from "./time"

/** The line's one row, created on first read. */
export function getLine(): Promise<SalesLine> {
  return db.salesLine.upsert({
    where: { id: "main" },
    create: { id: "main" },
    update: {},
  })
}

export const updateLine = (data: Prisma.SalesLineUpdateInput) =>
  db.salesLine.upsert({
    where: { id: "main" },
    create: { id: "main" },
    update: data,
  })

/** First touches the line sent today (the daily cap counts these, not replies). */
export function sentToday(now: Date, tz: string): Promise<number> {
  return db.salesMessage.count({
    where: {
      direction: "out",
      by: "line",
      status: { not: "failed" },
      createdAt: { gte: startOfZonedDay(now, tz) },
    },
  })
}

export const isUniqueViolation = (err: unknown): boolean =>
  typeof err === "object" &&
  err !== null &&
  (err as { code?: string }).code === "P2002"

/** The chat for a first touch: created in agent mode; an existing chat keeps its mode. */
export function chatForSend(input: {
  phone: string
  companyId: string | null
  wave: string | null
}): Promise<SalesChat> {
  return db.salesChat.upsert({
    where: { phone: input.phone },
    create: {
      phone: input.phone,
      companyId: input.companyId,
      wave: input.wave,
      mode: "agent",
    },
    update: {
      ...(input.companyId ? { companyId: input.companyId } : {}),
      ...(input.wave ? { wave: input.wave } : {}),
    },
  })
}

export function findDuplicateTouch(
  chatId: string,
  bodyHash: string,
  touch: number | null
) {
  return db.salesMessage.findFirst({
    where: {
      chatId,
      direction: "out",
      bodyHash,
      touch,
      status: { not: "failed" },
      evolutionId: { not: null },
    },
    select: { evolutionId: true },
  })
}

export async function recordOut(input: {
  chatId: string
  evolutionId: string
  text: string
  by: "agent" | "human" | "line"
  bodyHash?: string | null
  touch?: number | null
  at?: Date
}): Promise<SalesMessage | null> {
  try {
    const m = await db.salesMessage.create({
      data: {
        chatId: input.chatId,
        direction: "out",
        evolutionId: input.evolutionId,
        text: input.text,
        status: "sent",
        by: input.by,
        bodyHash: input.bodyHash ?? null,
        touch: input.touch ?? null,
        ...(input.at ? { createdAt: input.at } : {}),
        settledAt: new Date(),
      },
    })
    await db.salesChat.update({
      where: { id: input.chatId },
      data: {
        lastAt: input.at ?? new Date(),
        lastFrom: input.by === "human" ? "human" : "out",
      },
    })
    return m
  } catch (err) {
    if (isUniqueViolation(err)) return null // the webhook echo got there first
    throw err
  }
}

/** The chat a message belongs to: by phone, else by the @lid learned earlier. */
export async function findChatByAddress(
  phone: string | null,
  lid: string | null
): Promise<SalesChat | null> {
  if (phone) {
    const chat = await db.salesChat.findUnique({ where: { phone } })
    if (chat) {
      if (lid && chat.lid !== lid)
        await db.salesChat
          .update({ where: { id: chat.id }, data: { lid } })
          .catch(() => {})
      return chat
    }
  }
  if (lid) return db.salesChat.findUnique({ where: { lid } })
  return null
}

/** An inbound lead nobody had on a list: a chat with no company, agent mode. */
export function createInboundChat(
  phone: string,
  lid: string | null,
  mode = "agent"
) {
  return db.salesChat.create({
    data: { phone, lid, companyId: null, mode, stage: "new" },
  })
}

/** Store an inbound line once (Evolution may redeliver). False = already stored. */
export async function recordInbound(input: {
  chatId: string
  evolutionId: string
  text: string
  at: Date
}): Promise<boolean> {
  try {
    await db.salesMessage.create({
      data: {
        chatId: input.chatId,
        direction: "in",
        evolutionId: input.evolutionId,
        text: input.text,
        status: "received",
        by: "agent",
        createdAt: input.at,
      },
    })
    await db.salesChat.update({
      where: { id: input.chatId },
      data: { lastAt: input.at, lastFrom: "in" },
    })
    return true
  } catch (err) {
    if (isUniqueViolation(err)) return false
    throw err
  }
}

/** The inbound line that arrived last, for the burst's "am I still the newest" check. */
export const newestInbound = (chatId: string) =>
  db.salesMessage.findFirst({
    where: { chatId, direction: "in" },
    orderBy: { createdAt: "desc" },
    select: { evolutionId: true, createdAt: true },
  })

export const CLAIM_STALE_MS = 120_000

/**
 * Take every unanswered inbound line of the chat for one run. A line another run
 * claimed less than CLAIM_STALE_MS ago is left alone (that run is on it); an older
 * claim is a run that died, taken over. Returns the lines this run now owns.
 */
export async function claimInbound(
  chatId: string,
  token: string,
  now = new Date()
) {
  const stale = new Date(now.getTime() - CLAIM_STALE_MS)
  await db.salesMessage.updateMany({
    where: {
      chatId,
      direction: "in",
      settledAt: null,
      OR: [{ claimedAt: null }, { claimedAt: { lt: stale } }],
    },
    data: { claimToken: token, claimedAt: now },
  })
  return db.salesMessage.findMany({
    where: { chatId, direction: "in", settledAt: null, claimToken: token },
    orderBy: { createdAt: "asc" },
  })
}

export const settleInbound = (ids: string[]) =>
  db.salesMessage.updateMany({
    where: { id: { in: ids } },
    data: { settledAt: new Date() },
  })

/** A run that could not answer (paused, busy): give the lines back for the next pass. */
export const releaseInbound = (token: string) =>
  db.salesMessage.updateMany({
    where: { claimToken: token, settledAt: null },
    data: { claimToken: null, claimedAt: null },
  })

export const recentMessages = (chatId: string, n = 24) =>
  db.salesMessage
    .findMany({ where: { chatId }, orderBy: { createdAt: "desc" }, take: n })
    .then((rows) => rows.reverse())

const RANK: Record<string, number> = {
  failed: 0,
  received: 0,
  sent: 1,
  delivered: 2,
  read: 3,
}

/** Evolution's receipt for one of our messages; a status never goes backwards. */
export async function applyStatus(
  evolutionId: string,
  status: string
): Promise<boolean> {
  const row = await db.salesMessage.findUnique({
    where: { evolutionId },
    select: { id: true, status: true, direction: true },
  })
  if (!row || row.direction !== "out") return false
  if (status !== "failed" && (RANK[status] ?? 0) <= (RANK[row.status] ?? 0))
    return false
  await db.salesMessage.update({ where: { id: row.id }, data: { status } })
  return true
}
