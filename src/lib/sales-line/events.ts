// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import type { JidKey } from "./phone"

/** One stored/pushed message as Evolution v2 sends it in a webhook. */
export interface EvoMessage {
  key?: JidKey & { id?: string; fromMe?: boolean }
  pushName?: string | null
  messageType?: string
  message?: Record<string, unknown> | null
  messageTimestamp?: number | string
  // MESSAGES_UPDATE rows
  keyId?: string
  status?: string
}

type Payload = { event?: string; instance?: string; data?: unknown }

const eventName = (p: Payload) =>
  (p?.event ?? "").toLowerCase().replace(/_/g, ".")

export const isUpsert = (p: unknown) =>
  /messages\.upsert/.test(eventName(p as Payload))
export const isUpdate = (p: unknown) =>
  /messages\.update/.test(eventName(p as Payload))

function rows(d: unknown): unknown[] {
  if (Array.isArray(d)) return d
  if (
    d &&
    typeof d === "object" &&
    Array.isArray((d as { messages?: unknown }).messages)
  )
    return (d as { messages: unknown[] }).messages
  return d ? [d] : []
}

/** Evolution posts `{ event, instance, data }`; data is one message or a list. */
export function messagesOf(payload: unknown): EvoMessage[] {
  const p = payload as Payload
  return isUpsert(p) ? (rows(p.data) as EvoMessage[]) : []
}

/** Receipts: Evolution's status words → ours. SERVER_ACK is "sent", never a downgrade. */
export function mapStatus(
  s: string | undefined
): "sent" | "delivered" | "read" | "failed" | null {
  switch ((s ?? "").toUpperCase()) {
    case "SERVER_ACK":
    case "PENDING":
    case "SENT":
      return "sent"
    case "DELIVERY_ACK":
    case "DELIVERED":
      return "delivered"
    case "READ":
    case "PLAYED":
      return "read"
    case "ERROR":
    case "FAILED":
      return "failed"
    default:
      return null
  }
}

export function statusUpdatesOf(
  payload: unknown
): { id: string; status: "sent" | "delivered" | "read" | "failed" }[] {
  const p = payload as Payload
  if (!isUpdate(p)) return []
  const out: {
    id: string
    status: "sent" | "delivered" | "read" | "failed"
  }[] = []
  for (const r of rows(p.data) as EvoMessage[]) {
    const id = r.keyId ?? r.key?.id
    const status = mapStatus(r.status)
    if (id && status) out.push({ id, status })
  }
  return out
}

/** The words of a message: plain, extended, or a photo/video caption. Empty for pure media. */
export function messageText(
  message: Record<string, unknown> | null | undefined
): string {
  const m = (message ?? {}) as Record<string, unknown> & {
    conversation?: string
    extendedTextMessage?: { text?: string }
    imageMessage?: { caption?: string }
    videoMessage?: { caption?: string }
    documentMessage?: { caption?: string }
    buttonsResponseMessage?: { selectedDisplayText?: string }
    listResponseMessage?: { title?: string }
    ephemeralMessage?: { message?: Record<string, unknown> }
  }
  if (m.ephemeralMessage?.message)
    return messageText(m.ephemeralMessage.message)
  return (
    m.conversation ??
    m.extendedTextMessage?.text ??
    m.imageMessage?.caption ??
    m.videoMessage?.caption ??
    m.documentMessage?.caption ??
    m.buttonsResponseMessage?.selectedDisplayText ??
    m.listResponseMessage?.title ??
    ""
  ).trim()
}

/** A message with no words at all is a photo, voice note or file the agent cannot read. */
export const ATTACHMENT_TEXT = "[attachment]"
