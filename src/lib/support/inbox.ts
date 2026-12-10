// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

/**
 * The support inbox — one SupportItem per feedback item, from any door.
 *
 * `recordSupportItem` is what every door calls. It is idempotent on
 * (door, sourceRef) and NEVER throws: a failed write is logged and the door
 * carries on, so a broken inbox can never break a report, a chat or a webhook.
 *
 * The engine Mac reads and updates the items through /api/support/inbox.
 */

import { timingSafeEqual } from "node:crypto"
import type { Prisma } from "@prisma/client"
import { z } from "zod"

import { db } from "@/lib/db"

import type { SupportAttachment } from "./evidence"

export const SUPPORT_DOORS = ["REPORT", "CHATBOT", "WHATSAPP"] as const
export const SUPPORT_STATUSES = [
  "NEW",
  "READ",
  "GUIDE",
  "CHANGE",
  "DONE",
] as const

export type SupportDoorName = (typeof SUPPORT_DOORS)[number]
export type SupportStatusName = (typeof SUPPORT_STATUSES)[number]

const MAX_TEXT = 8000

export { attachmentSchema, type SupportAttachment } from "./evidence"

export interface RecordSupportItemInput {
  door: SupportDoorName
  /** Idempotency key within the door: "issue:123", "msg:<id>", "wa:<id>". */
  sourceRef: string
  text: string
  schoolId?: string | null
  /** The school's subdomain — resolved to schoolId when schoolId is absent. */
  schoolDomain?: string | null
  senderRole?: string | null
  lang?: string | null
  attachments?: SupportAttachment[]
  issueNumber?: number | null
  /** The signed-in person, when known; anonymous stays null. */
  userId?: string | null
}

/** Upsert one item; resolves to its id, or null when the write failed. */
export async function recordSupportItem(
  input: RecordSupportItemInput
): Promise<string | null> {
  try {
    const text = input.text.trim().slice(0, MAX_TEXT)
    if (!text && !input.attachments?.length) return null

    let schoolId = input.schoolId ?? null
    if (!schoolId && input.schoolDomain) {
      const school = await db.school.findUnique({
        where: { domain: input.schoolDomain },
        select: { id: true },
      })
      schoolId = school?.id ?? null
    }

    const data = {
      schoolId,
      senderRole: input.senderRole ?? null,
      lang: input.lang ?? null,
      text,
      attachments: (input.attachments ?? []) as Prisma.InputJsonValue,
      issueNumber: input.issueNumber ?? null,
    }
    const userId = input.userId ?? null
    const row = await db.supportItem.upsert({
      where: {
        door_sourceRef: { door: input.door, sourceRef: input.sourceRef },
      },
      create: { door: input.door, sourceRef: input.sourceRef, userId, ...data },
      // Text and links refresh; status and case belong to the engine and stay.
      update: {
        text: data.text,
        attachments: data.attachments,
        ...(data.issueNumber != null ? { issueNumber: data.issueNumber } : {}),
        // Never blanks a known person; reply, status and case stay untouched.
        ...(userId ? { userId } : {}),
      },
      select: { id: true },
    })
    return row.id
  } catch (err) {
    console.error("[support-inbox] record failed:", err)
    return null
  }
}

/** First label of a hostname when it is a school subdomain, else null. */
export function schoolDomainFromHost(host: string): string | null {
  const h = host.toLowerCase().split(":")[0]
  const parts = h.split(".")
  if (parts.length < 3) return null
  const label = parts[0]
  return label && label !== "www" ? label : null
}

/** Constant-time Bearer check against SUPPORT_INBOX_TOKEN (trimmed). */
export function checkInboxToken(
  request: Request
): "ok" | "unauthorized" | "unconfigured" {
  const secret = process.env.SUPPORT_INBOX_TOKEN?.trim()
  if (!secret) return "unconfigured"
  const header = request.headers.get("authorization") ?? ""
  const provided = header.startsWith("Bearer ")
    ? header.slice("Bearer ".length).trim()
    : ""
  const a = Buffer.from(provided)
  const b = Buffer.from(secret)
  if (a.length !== b.length) return "unauthorized"
  return timingSafeEqual(a, b) ? "ok" : "unauthorized"
}

export const inboxQuerySchema = z.object({
  since: z
    .string()
    .optional()
    .refine((v) => !v || !Number.isNaN(new Date(v).getTime()), "bad since"),
  limit: z.coerce.number().int().min(1).max(200).default(100),
  /** "1" / "true": text and reply come back through the scrub (see the route). */
  scrubbed: z
    .enum(["1", "true", "0", "false"])
    .optional()
    .transform((v) => v === "1" || v === "true"),
})

export const inboxPatchSchema = z
  .object({
    id: z.string().min(1),
    status: z
      .string()
      .transform((s) => s.toUpperCase())
      .pipe(z.enum(SUPPORT_STATUSES))
      .optional(),
    caseId: z.string().nullable().optional(),
    issueNumber: z.number().int().nullable().optional(),
    /** The approved answer, delivered once through the item's door. */
    reply: z.string().trim().min(1).max(2000).optional(),
  })
  .refine(
    (v) =>
      v.status !== undefined ||
      v.caseId !== undefined ||
      v.issueNumber !== undefined ||
      v.reply !== undefined,
    "nothing to update"
  )
