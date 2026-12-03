// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

/**
 * Magazine reads. Every query is scoped by `schoolId` from the viewer; none
 * takes an identity from the client. Mappers sign image and PDF URLs.
 */

import type { Prisma } from "@prisma/client"

import { db } from "@/lib/db"

import { resolveImageUrl, resolvePdfUrl } from "./media"
import type {
  IssueDetailDTO,
  IssuePageDTO,
  IssueSummaryDTO,
  MagazineViewer,
  ManageIssueDetail,
  ManageIssueRow,
} from "./types"

/** Readers see published issues that are due. */
export function readerIssueWhere(
  schoolId: string,
  now = new Date()
): Prisma.MagazineIssueWhereInput {
  return { schoolId, status: "PUBLISHED", publishedAt: { lte: now } }
}

const summarySelect = {
  id: true,
  number: true,
  title: true,
  coverKey: true,
  coverUrl: true,
  accentColor: true,
  publishedAt: true,
  _count: { select: { pages: true } },
  // The first page is the cover when none is chosen.
  pages: {
    orderBy: { order: "asc" },
    take: 1,
    select: { imageKey: true, imageUrl: true },
  },
} satisfies Prisma.MagazineIssueSelect

type SummaryRow = Prisma.MagazineIssueGetPayload<{
  select: typeof summarySelect
}>

interface ReadState {
  lastPage: number
}

async function gameCounts(
  schoolId: string,
  issueIds: string[]
): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  if (issueIds.length === 0) return out
  const rows = await db.magazinePage.groupBy({
    by: ["issueId"],
    where: { schoolId, issueId: { in: issueIds }, kind: "GAME" },
    _count: { _all: true },
  })
  for (const r of rows) out.set(r.issueId, r._count._all)
  return out
}

async function readStates(
  viewer: MagazineViewer,
  issueIds: string[]
): Promise<Map<string, ReadState>> {
  const out = new Map<string, ReadState>()
  if (issueIds.length === 0) return out
  const rows = await db.magazineRead.findMany({
    where: {
      schoolId: viewer.schoolId,
      userId: viewer.userId,
      issueId: { in: issueIds },
    },
    select: { issueId: true, lastPage: true },
  })
  for (const r of rows) out.set(r.issueId, { lastPage: r.lastPage })
  return out
}

async function toSummary(
  row: SummaryRow,
  games: Map<string, number>,
  reads: Map<string, ReadState>
): Promise<IssueSummaryDTO> {
  const first = row.pages[0]
  const read = reads.get(row.id)
  return {
    id: row.id,
    number: row.number,
    title: row.title,
    coverUrl: await resolveImageUrl(
      row.coverKey || row.coverUrl
        ? { key: row.coverKey, url: row.coverUrl }
        : { key: first?.imageKey, url: first?.imageUrl }
    ),
    accentColor: row.accentColor,
    publishedAt: row.publishedAt?.toISOString() ?? null,
    pageCount: row._count.pages,
    gameCount: games.get(row.id) ?? 0,
    lastPage: read ? read.lastPage : null,
    isRead: !!read,
  }
}

/** Published issues, newest first, with this viewer's read state. */
export async function listIssueSummaries(
  viewer: MagazineViewer
): Promise<IssueSummaryDTO[]> {
  const rows = await db.magazineIssue.findMany({
    where: readerIssueWhere(viewer.schoolId),
    select: summarySelect,
    orderBy: [{ publishedAt: "desc" }, { number: "desc" }],
  })
  const ids = rows.map((r) => r.id)
  const [games, reads] = await Promise.all([
    gameCounts(viewer.schoolId, ids),
    readStates(viewer, ids),
  ])
  return Promise.all(rows.map((r) => toSummary(r, games, reads)))
}

/** One published issue of the viewer's school, with signed pages. */
export async function findIssueDetail(
  viewer: MagazineViewer,
  issueId: string
): Promise<IssueDetailDTO | null> {
  const row = await db.magazineIssue.findFirst({
    where: { id: issueId, ...readerIssueWhere(viewer.schoolId) },
    select: {
      ...summarySelect,
      editorLetter: true,
      pdfKey: true,
    },
  })
  if (!row) return null
  const [pageRows, games, reads] = await Promise.all([
    db.magazinePage.findMany({
      where: { schoolId: viewer.schoolId, issueId: row.id },
      orderBy: { order: "asc" },
      select: {
        id: true,
        order: true,
        imageKey: true,
        imageUrl: true,
        width: true,
        height: true,
        section: true,
        title: true,
        summary: true,
        kind: true,
      },
    }),
    gameCounts(viewer.schoolId, [row.id]),
    readStates(viewer, [row.id]),
  ])
  const [summary, pdfUrl, pages] = await Promise.all([
    toSummary(row, games, reads),
    resolvePdfUrl(row.pdfKey, row.number),
    Promise.all(
      pageRows.map(
        async (p): Promise<IssuePageDTO> => ({
          id: p.id,
          order: p.order,
          imageUrl: await resolveImageUrl({ key: p.imageKey, url: p.imageUrl }),
          width: p.width,
          height: p.height,
          section: p.section,
          title: p.title,
          summary: p.summary,
          kind: p.kind,
        })
      )
    ),
  ])
  return { ...summary, editorLetter: row.editorLetter, pdfUrl, pages }
}

// ---------------------------------------------------------------------------
// Manager
// ---------------------------------------------------------------------------

export async function listManageIssues(schoolId: string): Promise<{
  issues: ManageIssueRow[]
  nextNumber: number
}> {
  const rows = await db.magazineIssue.findMany({
    where: { schoolId },
    select: { ...summarySelect, status: true, createdAt: true },
    orderBy: [{ number: "desc" }],
  })
  const issues = await Promise.all(
    rows.map(async (r): Promise<ManageIssueRow> => {
      const first = r.pages[0]
      return {
        id: r.id,
        number: r.number,
        title: r.title,
        status: r.status,
        pageCount: r._count.pages,
        publishedAt: r.publishedAt?.toISOString() ?? null,
        createdAt: r.createdAt.toISOString(),
        coverUrl: await resolveImageUrl(
          r.coverKey || r.coverUrl
            ? { key: r.coverKey, url: r.coverUrl }
            : { key: first?.imageKey, url: first?.imageUrl }
        ),
      }
    })
  )
  const max = rows.reduce((m, r) => Math.max(m, r.number), 0)
  return { issues, nextNumber: max + 1 }
}

export async function findManageIssue(
  schoolId: string,
  issueId: string
): Promise<ManageIssueDetail | null> {
  const row = await db.magazineIssue.findFirst({
    where: { id: issueId, schoolId },
    select: {
      id: true,
      number: true,
      title: true,
      editorLetter: true,
      accentColor: true,
      status: true,
      coverKey: true,
      pdfKey: true,
      pages: {
        orderBy: { order: "asc" },
        select: {
          id: true,
          order: true,
          imageKey: true,
          imageUrl: true,
          width: true,
          height: true,
          section: true,
          title: true,
          summary: true,
          kind: true,
        },
      },
    },
  })
  if (!row) return null
  const pages = await Promise.all(
    row.pages.map(async (p) => ({
      ...p,
      previewUrl: await resolveImageUrl({ key: p.imageKey, url: p.imageUrl }),
    }))
  )
  return {
    id: row.id,
    number: row.number,
    title: row.title,
    editorLetter: row.editorLetter,
    accentColor: row.accentColor,
    status: row.status,
    coverKey: row.coverKey,
    pdfKey: row.pdfKey,
    pages,
  }
}
