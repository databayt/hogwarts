// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import "server-only"

import { db } from "@/lib/db"

import {
  doorOrUnknown,
  isShortCode,
  openLeads,
  summarizeDoors,
  type DoorChannel,
  type DoorKind,
  type DoorStage,
  type DoorWeek,
  type OpenLead,
} from "./pure"

/**
 * The door ledger (hogwarts#660/#661). Every write is best-effort: a form, a
 * sign-up or a redirect must never fail because of this table, and the table
 * may not exist yet (its SQL runs later). Writes catch, log and return; the
 * missing-table case logs once per process, not once per visitor.
 */

let warnedMissing = false

function swallow(where: string, err: unknown): void {
  const code = (err as { code?: string })?.code
  if (
    code === "P2021" ||
    /lead_doors.*does not exist|relation .*lead_doors/i.test(String(err))
  ) {
    if (!warnedMissing) {
      warnedMissing = true
      console.warn(`[doors] ${where}: lead_doors table not created yet`)
    }
    return
  }
  console.error(`[doors] ${where} failed`, err)
}

export interface DoorWrite {
  door: string
  kind: DoorKind
  channel: DoorChannel
  campaign?: string
  source?: string
  medium?: string
  page?: string
  code?: string
  prospectId?: string
  leadId?: string
  schoolId?: string
  companyId?: string
  stage?: DoorStage
}

/** Write one row. Returns its id, or null when it could not be written. Never throws. */
export async function writeDoor(row: DoorWrite): Promise<string | null> {
  try {
    const created = await db.leadDoor.create({
      data: {
        door: doorOrUnknown(row.door),
        kind: row.kind,
        channel: row.channel,
        campaign: row.campaign,
        source: row.source,
        medium: row.medium,
        page: row.page,
        code: row.code && isShortCode(row.code) ? row.code : undefined,
        prospectId: row.prospectId,
        leadId: row.leadId,
        schoolId: row.schoolId,
        companyId: row.companyId,
        stage: row.stage ?? "none",
      },
      select: { id: true },
    })
    return created.id
  } catch (err) {
    swallow("write", err)
    return null
  }
}

/**
 * A lead row, once per prospect/school and channel: a form sent twice, or a
 * sign-up action called again, does not count twice. Never throws.
 */
export async function writeLeadOnce(row: DoorWrite): Promise<string | null> {
  try {
    const key = row.schoolId
      ? { schoolId: row.schoolId }
      : row.prospectId
        ? { prospectId: row.prospectId }
        : null
    if (key) {
      const seen = await db.leadDoor.findFirst({
        where: { kind: "lead", channel: row.channel, ...key },
        select: { id: true },
      })
      if (seen) {
        if (row.stage && row.stage !== "none") {
          await db.leadDoor.update({
            where: { id: seen.id },
            data: { stage: row.stage },
          })
        }
        return seen.id
      }
    }
  } catch (err) {
    swallow("dedupe", err)
    return null
  }
  return writeDoor({ ...row, kind: "lead" })
}

/**
 * A person who wrote to sales@ or hi@ (hogwarts#661), once per sender: `key` is
 * a keyed hash made on the Mac, so no address or text reaches this table. Called
 * again with `answered` it stamps the first answer. False = not saved, ask again.
 */
export async function recordEmailLead(lead: {
  key: string
  door: string
  receivedAt: Date
  companyId?: string
  answered: boolean
}): Promise<boolean> {
  try {
    const seen = await db.leadDoor.findFirst({
      where: { kind: "lead", channel: "email", leadId: lead.key },
      select: { id: true, firstAnsweredAt: true },
    })
    const stamp = { firstAnsweredAt: new Date(), answeredBy: "email" }
    if (!seen) {
      await db.leadDoor.create({
        data: {
          door: doorOrUnknown(lead.door),
          kind: "lead",
          channel: "email",
          leadId: lead.key,
          companyId: lead.companyId,
          createdAt: lead.receivedAt,
          ...(lead.answered ? stamp : {}),
        },
        select: { id: true },
      })
    } else if (lead.answered && !seen.firstAnsweredAt) {
      await db.leadDoor.updateMany({
        where: { id: seen.id, firstAnsweredAt: null },
        data: stamp,
      })
    }
    return true
  } catch (err) {
    swallow("email lead", err)
    return false
  }
}

export type AnswerResult = "ok" | "not_found" | "error"

/** Mark a lead answered. Keeps the FIRST answer time: a second call changes nothing. */
export async function markAnswered(
  id: string,
  answeredBy: string,
  stage?: DoorStage
): Promise<AnswerResult> {
  try {
    const first = await db.leadDoor.updateMany({
      where: { id, kind: "lead", firstAnsweredAt: null },
      data: {
        firstAnsweredAt: new Date(),
        answeredBy: answeredBy.slice(0, 60),
        ...(stage ? { stage } : {}),
      },
    })
    if (first.count === 0) {
      const row = await db.leadDoor.findFirst({
        where: { id, kind: "lead" },
        select: { id: true },
      })
      if (!row) return "not_found"
      if (stage) {
        await db.leadDoor.update({ where: { id }, data: { stage } })
      }
    }
    return "ok"
  } catch (err) {
    swallow("answer", err)
    return "error"
  }
}

export interface DoorReport {
  ready: boolean
  weeks: DoorWeek[]
  open: OpenLead[]
}

const SELECT = {
  id: true,
  door: true,
  kind: true,
  createdAt: true,
  firstAnsweredAt: true,
  stage: true,
  companyId: true,
} as const

/** The report the Machine app and the funnel read. `ready:false` while the table is missing. */
export async function doorReport(
  weeks = 8,
  now = new Date()
): Promise<DoorReport> {
  const since = new Date(now.getTime() - weeks * 7 * 86400000)
  try {
    const [recent, unanswered] = await Promise.all([
      db.leadDoor.findMany({
        where: { createdAt: { gte: since } },
        select: SELECT,
        orderBy: { createdAt: "desc" },
        take: 20000,
      }),
      db.leadDoor.findMany({
        where: { kind: "lead", firstAnsweredAt: null },
        select: SELECT,
        orderBy: { createdAt: "asc" },
        take: 200,
      }),
    ])
    return {
      ready: true,
      weeks: summarizeDoors(recent),
      open: openLeads(unanswered, now),
    }
  } catch (err) {
    swallow("report", err)
    return { ready: false, weeks: [], open: [] }
  }
}
