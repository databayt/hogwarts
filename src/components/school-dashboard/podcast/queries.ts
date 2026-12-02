// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

/**
 * Podcast reads. Every query is scoped by `schoolId` from the viewer; none
 * takes an identity from the client. Mappers sign media and cover URLs.
 */

import type { Prisma } from "@prisma/client"

import { db } from "@/lib/db"

import { resolveCoverUrl, resolveMediaUrl } from "./media"
import type {
  EpisodeDTO,
  EpisodeProgress,
  ManageEpisodeRow,
  ManageShowRow,
  PodcastViewer,
  ShowDTO,
} from "./types"

export type Lang = "ar" | "en"

/** Listeners see published shows, and published episodes that are due. */
export function listenerEpisodeWhere(
  schoolId: string,
  now = new Date()
): Prisma.PodcastEpisodeWhereInput {
  return {
    schoolId,
    status: "PUBLISHED",
    publishedAt: { lte: now },
    show: { published: true },
  }
}

const showSelect = {
  id: true,
  title: true,
  author: true,
  description: true,
  coverUrl: true,
  accentColor: true,
  category: true,
  cadence: true,
  published: true,
  order: true,
} satisfies Prisma.PodcastShowSelect

type ShowRow = Prisma.PodcastShowGetPayload<{ select: typeof showSelect }>

const episodeSelect = {
  id: true,
  showId: true,
  title: true,
  description: true,
  mediaUrl: true,
  mediaKey: true,
  mediaType: true,
  durationSec: true,
  coverUrl: true,
  sizeBytes: true,
  status: true,
  publishedAt: true,
  createdAt: true,
  show: {
    select: { title: true, coverUrl: true, accentColor: true },
  },
} satisfies Prisma.PodcastEpisodeSelect

type EpisodeRow = Prisma.PodcastEpisodeGetPayload<{
  select: typeof episodeSelect
}>

export interface ShowStats {
  count: number
  latest: Date | null
}

export async function showStats(
  schoolId: string,
  showIds: string[],
  now = new Date()
): Promise<Map<string, ShowStats>> {
  const out = new Map<string, ShowStats>()
  if (showIds.length === 0) return out
  const rows = await db.podcastEpisode.groupBy({
    by: ["showId"],
    where: {
      schoolId,
      showId: { in: showIds },
      status: "PUBLISHED",
      publishedAt: { lte: now },
    },
    _count: { _all: true },
    _max: { publishedAt: true },
  })
  for (const r of rows) {
    out.set(r.showId, { count: r._count._all, latest: r._max.publishedAt })
  }
  return out
}


export async function toShowDTO(
  row: ShowRow,
  stats: Map<string, ShowStats>,
  lang?: Lang
): Promise<ShowDTO> {
  const s = stats.get(row.id)
  return {
    id: row.id,
    title: row.title,
    author: row.author,
    description: row.description,
    coverUrl: await resolveCoverUrl(row.coverUrl),
    accentColor: row.accentColor,
    category: row.category,
    cadence: row.cadence,
    episodeCount: s?.count ?? 0,
    latestPublishedAt: s?.latest ? s.latest.toISOString() : null,
  }
}

export async function toEpisodeDTO(
  row: EpisodeRow,
  progress: EpisodeProgress | null,
  lang?: Lang
): Promise<EpisodeDTO> {
  const [mediaUrl, cover] = await Promise.all([
    resolveMediaUrl(row),
    resolveCoverUrl(row.coverUrl ?? row.show.coverUrl),
  ])
  return {
    id: row.id,
    showId: row.showId,
    showTitle: row.show.title,
    showAccentColor: row.show.accentColor,
    title: row.title,
    description: row.description,
    mediaUrl,
    mediaType: row.mediaType,
    durationSec: row.durationSec,
    coverUrl: cover,
    publishedAt: row.publishedAt ? row.publishedAt.toISOString() : null,
    progress,
  }
}

export async function progressMap(
  viewer: PodcastViewer,
  episodeIds: string[]
): Promise<Map<string, EpisodeProgress>> {
  const out = new Map<string, EpisodeProgress>()
  if (episodeIds.length === 0) return out
  const rows = await db.podcastProgress.findMany({
    where: {
      schoolId: viewer.schoolId,
      userId: viewer.userId,
      episodeId: { in: episodeIds },
    },
    select: { episodeId: true, positionSec: true, completed: true },
  })
  for (const r of rows) {
    out.set(r.episodeId, { positionSec: r.positionSec, completed: r.completed })
  }
  return out
}

export async function episodesToDTOs(
  viewer: PodcastViewer,
  rows: EpisodeRow[],
  lang?: Lang
): Promise<EpisodeDTO[]> {
  const progress = await progressMap(
    viewer,
    rows.map((r) => r.id)
  )
  return Promise.all(
    rows.map((r) => toEpisodeDTO(r, progress.get(r.id) ?? null, lang))
  )
}

export async function listPublishedShows(
  viewer: PodcastViewer,
  lang?: Lang,
  where: Prisma.PodcastShowWhereInput = {}
): Promise<ShowDTO[]> {
  const rows = await db.podcastShow.findMany({
    where: { schoolId: viewer.schoolId, published: true, ...where },
    select: showSelect,
    orderBy: [{ order: "asc" }, { createdAt: "asc" }],
  })
  const stats = await showStats(
    viewer.schoolId,
    rows.map((r) => r.id)
  )
  return Promise.all(rows.map((r) => toShowDTO(r, stats, lang)))
}

export async function findPublishedShow(
  viewer: PodcastViewer,
  showId: string,
  lang?: Lang
): Promise<ShowDTO | null> {
  const row = await db.podcastShow.findFirst({
    where: { id: showId, schoolId: viewer.schoolId, published: true },
    select: showSelect,
  })
  if (!row) return null
  const stats = await showStats(viewer.schoolId, [row.id])
  return toShowDTO(row, stats, lang)
}

export async function listEpisodes(
  viewer: PodcastViewer,
  opts: {
    showId?: string
    take?: number
    where?: Prisma.PodcastEpisodeWhereInput
    lang?: Lang
  } = {}
): Promise<EpisodeDTO[]> {
  const rows = await db.podcastEpisode.findMany({
    where: {
      ...listenerEpisodeWhere(viewer.schoolId),
      ...(opts.showId ? { showId: opts.showId } : {}),
      ...opts.where,
    },
    select: episodeSelect,
    orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }],
    take: opts.take,
  })
  return episodesToDTOs(viewer, rows, opts.lang)
}

export async function findEpisode(
  viewer: PodcastViewer,
  episodeId: string,
  lang?: Lang
): Promise<EpisodeDTO | null> {
  const row = await db.podcastEpisode.findFirst({
    where: { id: episodeId, ...listenerEpisodeWhere(viewer.schoolId) },
    select: episodeSelect,
  })
  if (!row) return null
  const [dto] = await episodesToDTOs(viewer, [row], lang)
  return dto
}

// ---- manager reads (no listener filter: drafts and hidden shows too) -------

export async function listManageShows(
  schoolId: string
): Promise<ManageShowRow[]> {
  const rows = await db.podcastShow.findMany({
    where: { schoolId },
    select: { ...showSelect, _count: { select: { followers: true } } },
    orderBy: [{ order: "asc" }, { createdAt: "asc" }],
  })
  const stats = await showStats(
    schoolId,
    rows.map((r) => r.id)
  )
  return Promise.all(
    rows.map(async (r) => ({
      ...(await toShowDTO(r, stats)),
      published: r.published,
      order: r.order,
      followerCount: r._count.followers,
    }))
  )
}

export async function listManageEpisodes(
  schoolId: string,
  showId?: string
): Promise<ManageEpisodeRow[]> {
  const rows = await db.podcastEpisode.findMany({
    where: { schoolId, ...(showId ? { showId } : {}) },
    select: episodeSelect,
    orderBy: [{ createdAt: "desc" }],
    take: 500,
  })
  return Promise.all(
    rows.map(async (r) => ({
      ...(await toEpisodeDTO(r, null)),
      status: r.status,
      sizeBytes: r.sizeBytes === null ? null : Number(r.sizeBytes),
      createdAt: r.createdAt.toISOString(),
    }))
  )
}
