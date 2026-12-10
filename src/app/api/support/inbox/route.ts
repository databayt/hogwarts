// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

/**
 * The support inbox, for the engine Mac. Bearer SUPPORT_INBOX_TOKEN.
 *
 *   GET   ?since=<ISO>&limit=<1..200>  items updated after `since`, oldest first
 *         &scrubbed=1  text and reply pass the scrub first: a clean one comes
 *         back as is, one with a phone, email, code or PIN is withheld (the
 *         scrub only judges, it never rewrites); attachments are dropped and
 *         `scrubHits` lists the kinds. Default (unset) is unchanged.
 *   PATCH { id, status?, caseId?, issueNumber?, reply? }  reply is delivered once
 *
 * Cross-tenant on purpose (the engine reads every school's items); the token
 * is the only gate, so it fails closed when unset.
 */

import { NextResponse } from "next/server"

import { db } from "@/lib/db"
import { withEvidenceUrls } from "@/lib/support/evidence-url"
import {
  checkInboxToken,
  inboxPatchSchema,
  inboxQuerySchema,
} from "@/lib/support/inbox"
import { scrub } from "@/lib/support/scrub"
import { deliverSupportReply, type SupportDelivery } from "@/lib/support/reply"

export const dynamic = "force-dynamic"

const itemSelect = {
  id: true,
  schoolId: true,
  door: true,
  senderRole: true,
  lang: true,
  text: true,
  attachments: true,
  status: true,
  caseId: true,
  issueNumber: true,
  sourceRef: true,
  reply: true,
  repliedAt: true,
  createdAt: true,
  updatedAt: true,
  school: { select: { domain: true } },
} as const

type Row = {
  id: string
  schoolId: string | null
  door: string
  senderRole: string | null
  lang: string | null
  text: string
  attachments: unknown
  status: string
  caseId: string | null
  issueNumber: number | null
  sourceRef: string | null
  reply: string | null
  repliedAt: Date | null
  createdAt: Date
  updatedAt: Date
  school: { domain: string } | null
}

function shape(r: Row, attachments: unknown) {
  return {
    id: r.id,
    schoolId: r.schoolId,
    schoolDomain: r.school?.domain ?? null,
    door: r.door.toLowerCase(),
    senderRole: r.senderRole,
    lang: r.lang,
    text: r.text,
    attachments,
    status: r.status.toLowerCase(),
    caseId: r.caseId,
    issueNumber: r.issueNumber,
    sourceRef: r.sourceRef,
    reply: r.reply,
    repliedAt: r.repliedAt?.toISOString() ?? null,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  }
}

/** The scrubbed view of an item: unclean text or reply is withheld, evidence dropped. */
function scrubbedShape(item: ReturnType<typeof shape>) {
  const kinds = new Set<string>()
  const clean = (value: string | null): string | null => {
    if (!value) return value
    const verdict = scrub(value)
    if (verdict.ok) return value
    for (const h of verdict.hits) kinds.add(h.kind)
    return "[withheld: personal data]"
  }
  const text = clean(item.text) as string
  const reply = clean(item.reply)
  return {
    ...item,
    text,
    reply,
    attachments: [],
    scrubbed: true as const,
    scrubHits: [...kinds],
  }
}

function gate(request: Request): NextResponse | null {
  const verdict = checkInboxToken(request)
  if (verdict === "unconfigured")
    return NextResponse.json({ error: "not configured" }, { status: 503 })
  if (verdict === "unauthorized")
    return NextResponse.json({ error: "unauthorized" }, { status: 401 })
  return null
}

export async function GET(request: Request) {
  const denied = gate(request)
  if (denied) return denied

  const url = new URL(request.url)
  const parsed = inboxQuerySchema.safeParse({
    since: url.searchParams.get("since") ?? undefined,
    limit: url.searchParams.get("limit") ?? undefined,
    scrubbed: url.searchParams.get("scrubbed") ?? undefined,
  })
  if (!parsed.success)
    return NextResponse.json({ error: "bad query" }, { status: 400 })
  const { since, limit, scrubbed } = parsed.data

  const rows = (await db.supportItem.findMany({
    where: since ? { updatedAt: { gt: new Date(since) } } : {},
    orderBy: { updatedAt: "asc" },
    take: limit,
    select: itemSelect,
  })) as Row[]

  const items = await Promise.all(
    rows.map(async (r) => {
      // Scrubbed mode never signs evidence links: it drops them.
      const item = shape(r, scrubbed ? [] : await withEvidenceUrls(r.attachments))
      return scrubbed ? scrubbedShape(item) : item
    })
  )
  const cursor = items.length
    ? items[items.length - 1].updatedAt
    : (since ?? null)
  return NextResponse.json({ items, cursor })
}

export async function PATCH(request: Request) {
  const denied = gate(request)
  if (denied) return denied

  const body = await request.json().catch(() => null)
  const parsed = inboxPatchSchema.safeParse(body)
  if (!parsed.success)
    return NextResponse.json({ error: "bad body" }, { status: 400 })
  const { id, status, caseId, issueNumber, reply } = parsed.data

  try {
    let delivered: SupportDelivery | undefined
    let replyData: { reply: string; repliedAt: Date; status: "DONE" } | null =
      null
    let target: {
      door: string
      sourceRef: string | null
      userId: string | null
      schoolId: string | null
      lang: string | null
    } | null = null

    if (reply !== undefined) {
      const current = await db.supportItem.findUnique({
        where: { id },
        select: {
          door: true,
          sourceRef: true,
          userId: true,
          schoolId: true,
          lang: true,
          repliedAt: true,
        },
      })
      if (!current)
        return NextResponse.json({ error: "not found" }, { status: 404 })
      if (current.repliedAt) {
        delivered = "already"
      } else {
        target = current
        replyData = { reply, repliedAt: new Date(), status: "DONE" }
      }
    }

    const row = (await db.supportItem.update({
      where: { id },
      data: {
        ...(status !== undefined ? { status } : {}),
        ...(caseId !== undefined ? { caseId } : {}),
        ...(issueNumber !== undefined ? { issueNumber } : {}),
        // Stored first: a failed delivery below never loses the reply.
        ...(replyData ?? {}),
      },
      select: itemSelect,
    })) as Row

    if (target && replyData)
      delivered = await deliverSupportReply(target, replyData.reply)

    return NextResponse.json({
      ok: true,
      item: shape(row, await withEvidenceUrls(row.attachments)),
      ...(delivered ? { delivered } : {}),
    })
  } catch (err) {
    const code = (err as { code?: string })?.code
    if (code === "P2025")
      return NextResponse.json({ error: "not found" }, { status: 404 })
    console.error("[support-inbox] patch failed:", err)
    return NextResponse.json({ error: "internal" }, { status: 500 })
  }
}
