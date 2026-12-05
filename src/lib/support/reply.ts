// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

/**
 * Deliver an approved support reply through the door the person used.
 *
 *   CHATBOT  → a new assistant message in the same thread (marked with a
 *              "Support team" line) + an in-app notification when the user
 *              is known.
 *   REPORT   → an in-app notification to the reporter. Never a comment on the
 *              public GitHub issue.
 *   WHATSAPP → stored only; those replies stay human-sent in the group.
 *
 * Never throws: the caller stores the reply first, so a failed delivery
 * returns "failed" and loses nothing.
 */

import { db } from "@/lib/db"
import { dispatchNotification } from "@/lib/dispatch-notification"

export type SupportDelivery =
  | "thread"
  | "notification"
  | "none"
  | "failed"
  | "already"

export interface DeliverableItem {
  door: string
  sourceRef: string | null
  userId: string | null
  schoolId: string | null
  lang: string | null
}

const SUPPORT_LINE = {
  ar: "— فريق الدعم",
  en: "— Support team",
} as const

const TITLE = {
  chat: { ar: "رد من فريق الدعم", en: "Reply from the support team" },
  report: { ar: "رد على بلاغك", en: "Reply to your report" },
} as const

const langOf = (l: string | null): "ar" | "en" => (l === "en" ? "en" : "ar")

/** "msg:<id>" or "tool:<id>" → the assistant message id. */
function messageIdOf(sourceRef: string | null): string | null {
  const m = sourceRef?.match(/^(?:msg|tool):(.+)$/)
  return m ? m[1] : null
}

async function notify(
  item: DeliverableItem,
  schoolId: string | null,
  kind: "chat" | "report",
  reply: string
): Promise<boolean> {
  if (!item.userId) return false
  let sid = schoolId ?? item.schoolId
  if (!sid) {
    const user = await db.user.findUnique({
      where: { id: item.userId },
      select: { schoolId: true },
    })
    sid = user?.schoolId ?? null
  }
  if (!sid) return false
  const lang = langOf(item.lang)
  const id = await dispatchNotification({
    schoolId: sid,
    userId: item.userId,
    type: "system_alert",
    title: TITLE[kind][lang],
    body: reply,
    lang,
  })
  return id !== null
}

export async function deliverSupportReply(
  item: DeliverableItem,
  reply: string
): Promise<SupportDelivery> {
  try {
    const lang = langOf(item.lang)
    if (item.door === "CHATBOT") {
      const messageId = messageIdOf(item.sourceRef)
      const source = messageId
        ? await db.chatbotMessage.findUnique({
            where: { id: messageId },
            select: { threadId: true, schoolId: true },
          })
        : null
      if (!source) {
        // No thread to answer in: the notification is the only door left.
        return (await notify(item, null, "chat", reply))
          ? "notification"
          : "none"
      }
      await db.chatbotMessage.create({
        data: {
          schoolId: source.schoolId,
          threadId: source.threadId,
          role: "ASSISTANT",
          content: `${SUPPORT_LINE[lang]}\n\n${reply}`,
          provider: "code",
        },
      })
      await db.chatbotThread.updateMany({
        where: { id: source.threadId, schoolId: source.schoolId },
        data: { messageCount: { increment: 1 }, lastMessageAt: new Date() },
      })
      await notify(item, source.schoolId, "chat", reply).catch((err) =>
        console.error("[support-reply] thread notification failed:", err)
      )
      return "thread"
    }
    if (item.door === "REPORT") {
      return (await notify(item, null, "report", reply))
        ? "notification"
        : "none"
    }
    return "none"
  } catch (err) {
    console.error("[support-reply] delivery failed:", err)
    return "failed"
  }
}
