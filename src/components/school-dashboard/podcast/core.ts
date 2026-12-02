// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

// NOT a "use server" module. Every function takes the viewer as an argument,
// and a server action must never accept a caller-supplied identity. The web
// actions (`./actions.ts`) resolve the viewer from the NextAuth session and the
// tenant; the mobile routes resolve it from the Bearer token. Same pattern as
// `live/actions/read-live-class.ts` and `lumos/data/catalog/course-progress-core.ts`.

import { PutObjectCommand } from "@aws-sdk/client-s3"
import { getSignedUrl } from "@aws-sdk/s3-request-presigner"

import { db } from "@/lib/db"
import {
  dispatchNotificationsToAudience,
  resolveSchoolLang,
} from "@/lib/dispatch-notification"
import { deleteObject, getObjectSize, getS3Client } from "@/lib/s3"
import {
  checkSchoolVideoQuota,
  decrementSchoolVideoUsage,
  incrementSchoolVideoUsage,
} from "@/components/lumos/lib/quota"

import { coverPrefix, mediaPrefix } from "./media"
import {
  ALLOWED_COVER_TYPES,
  ALLOWED_MEDIA_TYPES,
  canListenPodcast,
  canManagePodcast,
  MAX_COVER_BYTES,
  MAX_MEDIA_BYTES,
} from "./permissions"
import {
  findEpisode,
  findPublishedShow,
  listenerEpisodeWhere,
  listEpisodes,
  listManageEpisodes,
  listManageShows,
  listPublishedShows,
  type Lang,
} from "./queries"
import type {
  CoreResult,
  EpisodeDTO,
  EpisodePageDTO,
  HomeDTO,
  LibraryDTO,
  ManageEpisodeRow,
  ManageShowRow,
  PodcastViewer,
  ShowPageDTO,
} from "./types"
import {
  episodeCreateSchema,
  episodeUpdateSchema,
  followSchema,
  presignSchema,
  progressSchema,
  showCreateSchema,
  showUpdateSchema,
} from "./validation"

const ok = <T>(data: T): CoreResult<T> => ({ ok: true, data })
const fail = (
  error: Extract<CoreResult<never>, { ok: false }>["error"],
  message?: string
): CoreResult<never> => ({ ok: false, error, message })

const PRESIGN_EXPIRY_SECONDS = 60 * 60 // a 500 MB PUT on a slow line

function listener(viewer: PodcastViewer): CoreResult<never> | null {
  return canListenPodcast(viewer.role) && viewer.schoolId
    ? null
    : fail("FORBIDDEN")
}
function manager(viewer: PodcastViewer): CoreResult<never> | null {
  return canManagePodcast(viewer.role) && viewer.schoolId
    ? null
    : fail("FORBIDDEN")
}

// ---------------------------------------------------------------------------
// Listener reads
// ---------------------------------------------------------------------------

/**
 * Home: `upNext` is the in-progress episode with the latest progress; else the
 * newest published episode of a followed show; else the newest overall.
 */
export async function readHome(
  viewer: PodcastViewer,
  lang?: Lang
): Promise<CoreResult<HomeDTO>> {
  const denied = listener(viewer)
  if (denied) return denied
  const { schoolId, userId } = viewer

  const [shows, latest, inProgress, followed] = await Promise.all([
    listPublishedShows(viewer, lang),
    listEpisodes(viewer, { take: 12, lang }),
    db.podcastProgress.findFirst({
      where: {
        schoolId,
        userId,
        completed: false,
        positionSec: { gt: 0 },
        episode: listenerEpisodeWhere(schoolId),
      },
      orderBy: { updatedAt: "desc" },
      select: { episodeId: true },
    }),
    db.podcastFollow.findMany({
      where: { schoolId, userId },
      select: { showId: true },
    }),
  ])

  let upNext: EpisodeDTO | null = null
  if (inProgress) upNext = await findEpisode(viewer, inProgress.episodeId, lang)
  if (!upNext && followed.length > 0) {
    const [first] = await listEpisodes(viewer, {
      take: 1,
      lang,
      where: { showId: { in: followed.map((f) => f.showId) } },
    })
    upNext = first ?? null
  }
  if (!upNext) upNext = latest[0] ?? null

  return ok({ upNext, shows, latest })
}

export async function readShow(
  viewer: PodcastViewer,
  showId: string,
  lang?: Lang
): Promise<CoreResult<ShowPageDTO>> {
  const denied = listener(viewer)
  if (denied) return denied
  const show = await findPublishedShow(viewer, showId, lang)
  if (!show) return fail("NOT_FOUND")
  const [episodes, follow] = await Promise.all([
    listEpisodes(viewer, { showId, lang }),
    db.podcastFollow.findFirst({
      where: { schoolId: viewer.schoolId, userId: viewer.userId, showId },
      select: { id: true },
    }),
  ])
  return ok({ show, episodes, isFollowing: !!follow })
}

export async function readEpisode(
  viewer: PodcastViewer,
  episodeId: string,
  lang?: Lang
): Promise<CoreResult<EpisodePageDTO>> {
  const denied = listener(viewer)
  if (denied) return denied
  const episode = await findEpisode(viewer, episodeId, lang)
  if (!episode) return fail("NOT_FOUND")
  const show = await findPublishedShow(viewer, episode.showId, lang)
  if (!show) return fail("NOT_FOUND")
  return ok({ episode, show })
}

/** Followed shows, and the episodes the viewer started and has not finished. */
export async function readLibrary(
  viewer: PodcastViewer,
  lang?: Lang
): Promise<CoreResult<LibraryDTO>> {
  const denied = listener(viewer)
  if (denied) return denied
  const { schoolId, userId } = viewer
  const [follows, progress] = await Promise.all([
    db.podcastFollow.findMany({
      where: { schoolId, userId, show: { published: true } },
      select: { showId: true },
    }),
    db.podcastProgress.findMany({
      where: {
        schoolId,
        userId,
        completed: false,
        positionSec: { gt: 0 },
        episode: listenerEpisodeWhere(schoolId),
      },
      orderBy: { updatedAt: "desc" },
      take: 20,
      select: { episodeId: true },
    }),
  ])
  const followIds = follows.map((f) => f.showId)
  const [shows, inProgress] = await Promise.all([
    followIds.length
      ? listPublishedShows(viewer, lang, { id: { in: followIds } })
      : Promise.resolve([]),
    (async () => {
      const ids = progress.map((p) => p.episodeId)
      if (ids.length === 0) return [] as EpisodeDTO[]
      const list = await listEpisodes(viewer, {
        lang,
        where: { id: { in: ids } },
      })
      const order = new Map(ids.map((id, i) => [id, i]))
      return list.sort((a, b) => order.get(a.id)! - order.get(b.id)!)
    })(),
  ])
  return ok({ shows, inProgress })
}

// ---------------------------------------------------------------------------
// Listener writes
// ---------------------------------------------------------------------------

export async function setFollow(
  viewer: PodcastViewer,
  showId: string,
  input: unknown
): Promise<CoreResult<{ isFollowing: boolean }>> {
  const denied = listener(viewer)
  if (denied) return denied
  const parsed = followSchema.safeParse(input)
  if (!parsed.success) return fail("VALIDATION_ERROR")

  // A show of another school (or an unpublished one) is not there to follow.
  const show = await db.podcastShow.findFirst({
    where: { id: showId, schoolId: viewer.schoolId, published: true },
    select: { id: true },
  })
  if (!show) return fail("NOT_FOUND")

  if (parsed.data.follow) {
    await db.podcastFollow.upsert({
      where: { userId_showId: { userId: viewer.userId, showId } },
      create: { schoolId: viewer.schoolId, userId: viewer.userId, showId },
      update: {},
    })
  } else {
    await db.podcastFollow.deleteMany({
      where: { schoolId: viewer.schoolId, userId: viewer.userId, showId },
    })
  }
  return ok({ isFollowing: parsed.data.follow })
}

/**
 * Idempotent upsert, so the player can save every 10 s, on pause and on
 * `pagehide` without coordinating. The position is clamped to the episode's
 * length; `completed` is sticky only within one call (a re-listen from the
 * start may clear it).
 */
export async function saveProgress(
  viewer: PodcastViewer,
  episodeId: string,
  input: unknown
): Promise<CoreResult<{ ok: true }>> {
  const denied = listener(viewer)
  if (denied) return denied
  const parsed = progressSchema.safeParse(input)
  if (!parsed.success) return fail("VALIDATION_ERROR")

  const episode = await db.podcastEpisode.findFirst({
    where: { id: episodeId, ...listenerEpisodeWhere(viewer.schoolId) },
    select: { id: true, durationSec: true },
  })
  if (!episode) return fail("NOT_FOUND")

  const max = episode.durationSec > 0 ? episode.durationSec : 24 * 3600
  const positionSec = Math.min(Math.floor(parsed.data.positionSec), max)
  const completed =
    parsed.data.completed ||
    (episode.durationSec > 0 && positionSec >= episode.durationSec * 0.95)

  await db.podcastProgress.upsert({
    where: { userId_episodeId: { userId: viewer.userId, episodeId } },
    create: {
      schoolId: viewer.schoolId,
      userId: viewer.userId,
      episodeId,
      positionSec,
      completed,
    },
    update: { positionSec, completed },
  })
  return ok({ ok: true })
}

// ---------------------------------------------------------------------------
// Manager: uploads
// ---------------------------------------------------------------------------

const sanitize = (s: string) => s.replace(/[^a-zA-Z0-9.-]/g, "_").slice(-80)

/**
 * A presigned direct-to-S3 PUT for an episode or a cover. Large files never
 * pass through the server (the same lane as the lesson video, see
 * `@/lib/upload/presign`). The key sits under `podcast/<schoolId>/…`; episode
 * create refuses any key outside that prefix.
 *
 * Quota: the school's video-storage quota is checked here for media. The chunked
 * `file/upload` pipeline is NOT used: see README "Upload".
 */
export async function presignPodcastUpload(
  viewer: PodcastViewer,
  input: unknown
): Promise<
  CoreResult<{
    uploadUrl: string
    key: string
    headers: Record<string, string>
    expiresIn: number
  }>
> {
  const denied = manager(viewer)
  if (denied) return denied
  const parsed = presignSchema.safeParse(input)
  if (!parsed.success) return fail("VALIDATION_ERROR")
  const { kind, filename, contentType, size } = parsed.data

  const isMedia = kind === "media"
  const types: readonly string[] = isMedia
    ? ALLOWED_MEDIA_TYPES
    : ALLOWED_COVER_TYPES
  const cap = isMedia ? MAX_MEDIA_BYTES : MAX_COVER_BYTES
  if (!types.includes(contentType) || size > cap) {
    return fail("VALIDATION_ERROR", "type or size not allowed")
  }
  if (isMedia) {
    const quota = await checkSchoolVideoQuota(viewer.schoolId, size)
    if (!quota.allowed) return fail("QUOTA_EXCEEDED")
  }

  const client = getS3Client()
  if (!client) return fail("UNKNOWN", "storage not configured")

  const prefix = isMedia
    ? mediaPrefix(viewer.schoolId)
    : coverPrefix(viewer.schoolId)
  const key = `${prefix}${Date.now()}_${sanitize(filename)}`
  const command = new PutObjectCommand({
    Bucket: process.env.AWS_S3_BUCKET!,
    Key: key,
    ContentType: contentType,
    ContentLength: size,
  })
  // @ts-expect-error - AWS SDK @smithy/types version mismatch between packages
  const uploadUrl: string = await getSignedUrl(client, command, {
    expiresIn: PRESIGN_EXPIRY_SECONDS,
  })
  return ok({
    uploadUrl,
    key,
    headers: { "Content-Type": contentType },
    expiresIn: PRESIGN_EXPIRY_SECONDS,
  })
}

/** A cover is a key under this school's cover prefix, an https URL, or a /path. */
function coverAllowed(schoolId: string, value: string): boolean {
  if (/^https:\/\//i.test(value) || value.startsWith("/")) return true
  return value.startsWith(coverPrefix(schoolId)) && !value.includes("..")
}

// ---------------------------------------------------------------------------
// Manager: shows
// ---------------------------------------------------------------------------

export async function manageListShows(
  viewer: PodcastViewer
): Promise<CoreResult<ManageShowRow[]>> {
  const denied = manager(viewer)
  if (denied) return denied
  return ok(await listManageShows(viewer.schoolId))
}

export async function manageListEpisodes(
  viewer: PodcastViewer,
  showId?: string
): Promise<CoreResult<ManageEpisodeRow[]>> {
  const denied = manager(viewer)
  if (denied) return denied
  return ok(await listManageEpisodes(viewer.schoolId, showId))
}

export async function createShow(
  viewer: PodcastViewer,
  input: unknown
): Promise<CoreResult<{ id: string }>> {
  const denied = manager(viewer)
  if (denied) return denied
  const parsed = showCreateSchema.safeParse(input)
  if (!parsed.success) return fail("VALIDATION_ERROR")
  if (
    parsed.data.coverUrl &&
    !coverAllowed(viewer.schoolId, parsed.data.coverUrl)
  ) {
    return fail("VALIDATION_ERROR", "cover")
  }
  const row = await db.podcastShow.create({
    data: {
      ...parsed.data,
      schoolId: viewer.schoolId,
      createdById: viewer.userId,
    },
    select: { id: true },
  })
  return ok(row)
}

export async function updateShow(
  viewer: PodcastViewer,
  showId: string,
  input: unknown
): Promise<CoreResult<{ id: string }>> {
  const denied = manager(viewer)
  if (denied) return denied
  const parsed = showUpdateSchema.safeParse(input)
  if (!parsed.success) return fail("VALIDATION_ERROR")
  if (
    parsed.data.coverUrl &&
    !coverAllowed(viewer.schoolId, parsed.data.coverUrl)
  ) {
    return fail("VALIDATION_ERROR", "cover")
  }
  const found = await db.podcastShow.findFirst({
    where: { id: showId, schoolId: viewer.schoolId },
    select: { id: true },
  })
  if (!found) return fail("NOT_FOUND")
  await db.podcastShow.update({ where: { id: showId }, data: parsed.data })
  return ok({ id: showId })
}

export async function deleteShow(
  viewer: PodcastViewer,
  showId: string
): Promise<CoreResult<{ id: string }>> {
  const denied = manager(viewer)
  if (denied) return denied
  const found = await db.podcastShow.findFirst({
    where: { id: showId, schoolId: viewer.schoolId },
    select: { id: true },
  })
  if (!found) return fail("NOT_FOUND")
  const episodes = await db.podcastEpisode.findMany({
    where: { showId, schoolId: viewer.schoolId },
    select: { mediaKey: true, sizeBytes: true },
  })
  await db.podcastShow.delete({ where: { id: showId } })
  await releaseStorage(viewer.schoolId, episodes)
  return ok({ id: showId })
}

async function releaseStorage(
  schoolId: string,
  rows: { mediaKey: string | null; sizeBytes: bigint | null }[]
) {
  let bytes = BigInt(0)
  for (const r of rows) {
    if (r.mediaKey?.startsWith(mediaPrefix(schoolId))) {
      await deleteObject(r.mediaKey)
      bytes += r.sizeBytes ?? BigInt(0)
    }
  }
  if (bytes > BigInt(0)) await decrementSchoolVideoUsage(schoolId, bytes)
}

// ---------------------------------------------------------------------------
// Manager: episodes
// ---------------------------------------------------------------------------

export async function createEpisode(
  viewer: PodcastViewer,
  input: unknown
): Promise<CoreResult<{ id: string }>> {
  const denied = manager(viewer)
  if (denied) return denied
  const parsed = episodeCreateSchema.safeParse(input)
  if (!parsed.success) return fail("VALIDATION_ERROR")
  const d = parsed.data

  const show = await db.podcastShow.findFirst({
    where: { id: d.showId, schoolId: viewer.schoolId },
    select: { id: true },
  })
  if (!show) return fail("NOT_FOUND")
  if (d.coverUrl && !coverAllowed(viewer.schoolId, d.coverUrl)) {
    return fail("VALIDATION_ERROR", "cover")
  }

  let mediaUrl = d.mediaUrl ?? ""
  let sizeBytes: bigint | null = null
  if (d.mediaKey) {
    // The key comes from the client. It must sit under THIS school's prefix
    // and exist, or a manager could mint signed URLs for another school's
    // object.
    if (!d.mediaKey.startsWith(mediaPrefix(viewer.schoolId))) {
      return fail("VALIDATION_ERROR", "mediaKey")
    }
    const size = await getObjectSize(d.mediaKey)
    if (size === null) return fail("VALIDATION_ERROR", "mediaKey not found")
    sizeBytes = BigInt(size)
    const bucket = process.env.AWS_S3_BUCKET
    const region = process.env.AWS_REGION || "us-east-1"
    mediaUrl = `https://${bucket}.s3.${region}.amazonaws.com/${d.mediaKey}`
  } else if (!/^https:\/\//i.test(mediaUrl) && !mediaUrl.startsWith("/")) {
    return fail("VALIDATION_ERROR", "mediaUrl")
  } else if (d.sizeBytes) {
    sizeBytes = BigInt(d.sizeBytes)
  }

  const now = new Date()
  const row = await db.podcastEpisode.create({
    data: {
      schoolId: viewer.schoolId,
      showId: d.showId,
      title: d.title,
      description: d.description ?? null,
      mediaUrl,
      mediaKey: d.mediaKey ?? null,
      mediaType: d.mediaType,
      durationSec: d.durationSec,
      coverUrl: d.coverUrl ?? null,
      sizeBytes,
      status: d.publish ? "PUBLISHED" : "DRAFT",
      publishedAt: d.publish ? now : null,
      createdById: viewer.userId,
    },
    select: { id: true },
  })
  if (d.mediaKey && sizeBytes) {
    await incrementSchoolVideoUsage(viewer.schoolId, sizeBytes)
  }
  if (d.publish) await notifyFollowers(viewer, row.id)
  return ok(row)
}

export async function updateEpisode(
  viewer: PodcastViewer,
  episodeId: string,
  input: unknown
): Promise<CoreResult<{ id: string }>> {
  const denied = manager(viewer)
  if (denied) return denied
  const parsed = episodeUpdateSchema.safeParse(input)
  if (!parsed.success) return fail("VALIDATION_ERROR")
  if (
    parsed.data.coverUrl &&
    !coverAllowed(viewer.schoolId, parsed.data.coverUrl)
  ) {
    return fail("VALIDATION_ERROR", "cover")
  }
  const found = await db.podcastEpisode.findFirst({
    where: { id: episodeId, schoolId: viewer.schoolId },
    select: { id: true },
  })
  if (!found) return fail("NOT_FOUND")
  await db.podcastEpisode.update({
    where: { id: episodeId },
    data: parsed.data,
  })
  return ok({ id: episodeId })
}

export async function deleteEpisode(
  viewer: PodcastViewer,
  episodeId: string
): Promise<CoreResult<{ id: string }>> {
  const denied = manager(viewer)
  if (denied) return denied
  const found = await db.podcastEpisode.findFirst({
    where: { id: episodeId, schoolId: viewer.schoolId },
    select: { mediaKey: true, sizeBytes: true },
  })
  if (!found) return fail("NOT_FOUND")
  await db.podcastEpisode.delete({ where: { id: episodeId } })
  await releaseStorage(viewer.schoolId, [found])
  return ok({ id: episodeId })
}

/** Publish or unpublish. Publishing for the first time notifies followers. */
export async function setEpisodePublished(
  viewer: PodcastViewer,
  episodeId: string,
  publish: boolean
): Promise<CoreResult<{ id: string; status: "DRAFT" | "PUBLISHED" }>> {
  const denied = manager(viewer)
  if (denied) return denied
  const found = await db.podcastEpisode.findFirst({
    where: { id: episodeId, schoolId: viewer.schoolId },
    select: { id: true, status: true },
  })
  if (!found) return fail("NOT_FOUND")

  if (publish) {
    if (found.status === "PUBLISHED") {
      return ok({ id: episodeId, status: "PUBLISHED" })
    }
    await db.podcastEpisode.update({
      where: { id: episodeId },
      data: { status: "PUBLISHED", publishedAt: new Date() },
    })
    await notifyFollowers(viewer, episodeId)
    return ok({ id: episodeId, status: "PUBLISHED" })
  }
  await db.podcastEpisode.update({
    where: { id: episodeId },
    data: { status: "DRAFT", publishedAt: null },
  })
  return ok({ id: episodeId, status: "DRAFT" })
}

/**
 * `Notification` rows (type `podcast_episode`) for the show's followers, on
 * the in_app and push channels so the existing FCM / Web Push crons deliver
 * them (`process-push-notifications`). Best-effort: a failed fan-out never
 * fails the publish.
 */
async function notifyFollowers(viewer: PodcastViewer, episodeId: string) {
  try {
    const ep = await db.podcastEpisode.findFirst({
      where: { id: episodeId, schoolId: viewer.schoolId },
      select: {
        id: true,
        showId: true,
        title: true,
        show: { select: { title: true } },
      },
    })
    if (!ep) return
    const followers = await db.podcastFollow.findMany({
      where: { schoolId: viewer.schoolId, showId: ep.showId },
      select: { userId: true },
    })
    const targetUserIds = followers
      .map((f) => f.userId)
      .filter((id) => id !== viewer.userId)
    if (targetUserIds.length === 0) return
    const lang = await resolveSchoolLang(viewer.schoolId)
    await dispatchNotificationsToAudience({
      schoolId: viewer.schoolId,
      type: "podcast_episode",
      title: ep.show.title,
      body: ep.title,
      lang,
      actorId: viewer.userId,
      channels: ["in_app", "push"],
      metadata: {
        showId: ep.showId,
        episodeId: ep.id,
        url: `/podcast/episode/${ep.id}`,
        deep_link: `/podcast/episode/${ep.id}`,
      },
      targetUserIds,
    })
  } catch (error) {
    console.error("[podcast] notifyFollowers failed:", error)
  }
}
