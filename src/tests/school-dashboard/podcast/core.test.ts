// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
//
// The podcast core: tenant isolation, who may manage, follow, progress and
// the "Up Next" choice. Invented data only (public repo).

import { beforeEach, describe, expect, it, vi } from "vitest"

import { db } from "@/lib/db"
import * as core from "@/components/school-dashboard/podcast/core"
import type { PodcastViewer } from "@/components/school-dashboard/podcast/types"

vi.mock("@/lib/db", () => ({
  db: {
    podcastShow: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    podcastEpisode: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      groupBy: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    podcastFollow: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      upsert: vi.fn(),
      deleteMany: vi.fn(),
    },
    podcastProgress: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      upsert: vi.fn(),
    },
  },
}))
vi.mock("@/lib/s3", () => ({
  getSignedReadUrl: vi.fn(async (key: string) => `https://signed.test/${key}`),
  getObjectSize: vi.fn(async () => 1024),
  getS3Client: vi.fn(() => null),
  deleteObject: vi.fn(async () => true),
}))
vi.mock("@/lib/dispatch-notification", () => ({
  dispatchNotificationsToAudience: vi.fn(async () => ({ created: 1 })),
  resolveSchoolLang: vi.fn(async () => "ar"),
}))
vi.mock("@/components/lumos/lib/quota", () => ({
  checkSchoolVideoQuota: vi.fn(async () => ({ allowed: true })),
  incrementSchoolVideoUsage: vi.fn(async () => BigInt(0)),
  decrementSchoolVideoUsage: vi.fn(async () => BigInt(0)),
}))

const mdb = vi.mocked(db, true)

const student: PodcastViewer = {
  userId: "u-student",
  schoolId: "school-a",
  role: "STUDENT",
}
const admin: PodcastViewer = {
  userId: "u-admin",
  schoolId: "school-a",
  role: "ADMIN",
}
const outsider: PodcastViewer = {
  userId: "u-other",
  schoolId: "school-b",
  role: "STUDENT",
}

const showRow = {
  id: "show-1",
  title: "Morning Radio",
  author: "The School",
  description: null,
  coverUrl: null,
  accentColor: "#6b4a2f",
  category: null,
  cadence: null,
  published: true,
  order: 0,
}
const episodeRow = (id: string, publishedAt: string) => ({
  id,
  showId: "show-1",
  title: `Episode ${id}`,
  description: null,
  mediaUrl: "https://media.test/x.mp3",
  mediaKey: null,
  mediaType: "AUDIO" as const,
  durationSec: 1000,
  coverUrl: null,
  sizeBytes: null,
  status: "PUBLISHED" as const,
  publishedAt: new Date(publishedAt),
  createdAt: new Date(publishedAt),
  show: { title: "Morning Radio", coverUrl: null },
})

/** Scalar equality only: enough to prove a query is scoped by schoolId. */
function scoped<T extends { id?: string; schoolId?: string }>(rows: T[]) {
  return async (args: { where: { id?: string; schoolId?: string } }) =>
    rows.find(
      (r) =>
        (args.where.id === undefined || r.id === args.where.id) &&
        (args.where.schoolId === undefined ||
          r.schoolId === args.where.schoolId)
    ) ?? null
}

beforeEach(() => {
  vi.clearAllMocks()
  mdb.podcastEpisode.groupBy.mockResolvedValue([] as never)
  mdb.podcastProgress.findMany.mockResolvedValue([] as never)
  mdb.podcastEpisode.findMany.mockResolvedValue([] as never)
  mdb.podcastFollow.findFirst.mockResolvedValue(null as never)
})

describe("tenant isolation", () => {
  beforeEach(() => {
    mdb.podcastShow.findFirst.mockImplementation(
      scoped([{ ...showRow, schoolId: "school-a" }]) as never
    )
    mdb.podcastEpisode.findFirst.mockImplementation(
      scoped([
        { ...episodeRow("ep-1", "2026-12-01"), schoolId: "school-a" },
      ]) as never
    )
  })

  it("another school's show is not found", async () => {
    const own = await core.readShow(student, "show-1")
    expect(own.ok).toBe(true)
    const foreign = await core.readShow(outsider, "show-1")
    expect(foreign).toMatchObject({ ok: false, error: "NOT_FOUND" })
  })

  it("every read is scoped by the viewer's schoolId", async () => {
    await core.readShow(outsider, "show-1")
    expect(mdb.podcastShow.findFirst.mock.calls[0][0]?.where).toMatchObject({
      schoolId: "school-b",
    })
  })

  it("following another school's show is refused", async () => {
    const res = await core.setFollow(outsider, "show-1", { follow: true })
    expect(res).toMatchObject({ ok: false, error: "NOT_FOUND" })
    expect(mdb.podcastFollow.upsert).not.toHaveBeenCalled()
  })

  it("saving progress on another school's episode is refused", async () => {
    const res = await core.saveProgress(outsider, "ep-1", {
      positionSec: 10,
      completed: false,
    })
    expect(res).toMatchObject({ ok: false, error: "NOT_FOUND" })
    expect(mdb.podcastProgress.upsert).not.toHaveBeenCalled()
  })

  it("a manager cannot mint a signed URL for another school's object", async () => {
    mdb.podcastShow.findFirst.mockResolvedValue({ id: "show-1" } as never)
    const res = await core.createEpisode(admin, {
      showId: "show-1",
      title: "x",
      mediaKey: "podcast/school-b/media/1_x.mp3",
      mediaType: "AUDIO",
      durationSec: 10,
    })
    expect(res).toMatchObject({ ok: false, error: "VALIDATION_ERROR" })
    expect(mdb.podcastEpisode.create).not.toHaveBeenCalled()
  })
})

describe("who may manage", () => {
  it("a student cannot create a show, an episode, or publish", async () => {
    expect(
      await core.createShow(student, { title: "t", author: "a" })
    ).toMatchObject({
      ok: false,
      error: "FORBIDDEN",
    })
    expect(
      await core.createEpisode(student, {
        showId: "show-1",
        title: "t",
        mediaUrl: "https://media.test/x.mp3",
      })
    ).toMatchObject({ ok: false, error: "FORBIDDEN" })
    expect(await core.setEpisodePublished(student, "ep-1", true)).toMatchObject(
      {
        ok: false,
        error: "FORBIDDEN",
      }
    )
    expect(
      await core.presignPodcastUpload(student, {
        kind: "media",
        filename: "a.mp3",
        contentType: "audio/mpeg",
        size: 10,
      })
    ).toMatchObject({ ok: false, error: "FORBIDDEN" })
    expect(mdb.podcastShow.create).not.toHaveBeenCalled()
    expect(mdb.podcastEpisode.create).not.toHaveBeenCalled()
    expect(mdb.podcastEpisode.update).not.toHaveBeenCalled()
  })

  it("an admin can create a show in their own school", async () => {
    mdb.podcastShow.create.mockResolvedValue({ id: "show-9" } as never)
    const res = await core.createShow(admin, { title: "t", author: "a" })
    expect(res).toEqual({ ok: true, data: { id: "show-9" } })
    expect(mdb.podcastShow.create.mock.calls[0][0].data).toMatchObject({
      schoolId: "school-a",
      createdById: "u-admin",
    })
  })
})

describe("follow", () => {
  beforeEach(() => {
    mdb.podcastShow.findFirst.mockResolvedValue({ id: "show-1" } as never)
  })

  it("toggles on and off", async () => {
    const on = await core.setFollow(student, "show-1", { follow: true })
    expect(on).toEqual({ ok: true, data: { isFollowing: true } })
    expect(mdb.podcastFollow.upsert).toHaveBeenCalledTimes(1)

    const off = await core.setFollow(student, "show-1", { follow: false })
    expect(off).toEqual({ ok: true, data: { isFollowing: false } })
    expect(mdb.podcastFollow.deleteMany).toHaveBeenCalledWith({
      where: { schoolId: "school-a", userId: "u-student", showId: "show-1" },
    })
  })

  it("rejects a malformed body", async () => {
    const res = await core.setFollow(student, "show-1", { follow: "yes" })
    expect(res).toMatchObject({ ok: false, error: "VALIDATION_ERROR" })
  })
})

describe("progress", () => {
  beforeEach(() => {
    mdb.podcastEpisode.findFirst.mockResolvedValue({
      id: "ep-1",
      durationSec: 1000,
    } as never)
  })

  it("upserts by (user, episode) with the school", async () => {
    const res = await core.saveProgress(student, "ep-1", {
      positionSec: 120.7,
      completed: false,
    })
    expect(res).toEqual({ ok: true, data: { ok: true } })
    expect(mdb.podcastProgress.upsert).toHaveBeenCalledWith({
      where: { userId_episodeId: { userId: "u-student", episodeId: "ep-1" } },
      create: {
        schoolId: "school-a",
        userId: "u-student",
        episodeId: "ep-1",
        positionSec: 120,
        completed: false,
      },
      update: { positionSec: 120, completed: false },
    })
  })

  it("marks completed at 95% and clamps to the episode length", async () => {
    await core.saveProgress(student, "ep-1", {
      positionSec: 960,
      completed: false,
    })
    expect(mdb.podcastProgress.upsert.mock.calls[0][0].update).toMatchObject({
      completed: true,
    })
    await core.saveProgress(student, "ep-1", {
      positionSec: 5000,
      completed: false,
    })
    expect(mdb.podcastProgress.upsert.mock.calls[1][0].update).toMatchObject({
      positionSec: 1000,
    })
  })
})

describe("home: up next", () => {
  beforeEach(() => {
    mdb.podcastShow.findMany.mockResolvedValue([showRow] as never)
    const newest = episodeRow("ep-new", "2026-12-02")
    const older = episodeRow("ep-old", "2026-11-20")
    mdb.podcastEpisode.findMany.mockResolvedValue([newest, older] as never)
    mdb.podcastFollow.findMany.mockResolvedValue([] as never)
    mdb.podcastEpisode.findFirst.mockResolvedValue(older as never)
  })

  it("picks the in-progress episode over the newest", async () => {
    mdb.podcastProgress.findFirst.mockResolvedValue({
      episodeId: "ep-old",
    } as never)
    mdb.podcastProgress.findMany.mockResolvedValue([
      { episodeId: "ep-old", positionSec: 300, completed: false },
    ] as never)
    const res = await core.readHome(student)
    expect(res.ok && res.data.upNext?.id).toBe("ep-old")
    expect(res.ok && res.data.upNext?.progress).toEqual({
      positionSec: 300,
      completed: false,
    })
  })

  it("falls back to the newest episode when nothing is in progress", async () => {
    mdb.podcastProgress.findFirst.mockResolvedValue(null as never)
    const res = await core.readHome(student)
    expect(res.ok && res.data.upNext?.id).toBe("ep-new")
  })

  it("signs the media key and falls back to the show cover", async () => {
    mdb.podcastProgress.findFirst.mockResolvedValue(null as never)
    mdb.podcastEpisode.findMany.mockResolvedValue([
      {
        ...episodeRow("ep-k", "2026-12-02"),
        mediaKey: "podcast/school-a/media/1_x.mp3",
        show: {
          title: "Morning Radio",
          coverUrl: "podcast/school-a/cover/1_c.jpg",
        },
      },
    ] as never)
    const res = await core.readHome(student)
    const ep = res.ok ? res.data.latest[0] : null
    expect(ep?.mediaUrl).toBe(
      "https://signed.test/podcast/school-a/media/1_x.mp3"
    )
    expect(ep?.coverUrl).toBe(
      "https://signed.test/podcast/school-a/cover/1_c.jpg"
    )
  })
})
