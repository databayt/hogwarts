// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
//
// The magazine core: tenant isolation, who may manage, publish + notify, key
// checks, page order, read progress. Invented data only (public repo).

import { beforeEach, describe, expect, it, vi } from "vitest"

import { db } from "@/lib/db"
import { dispatchNotificationsToAudience } from "@/lib/dispatch-notification"
import * as core from "@/components/school-dashboard/magazine/core"
import type { MagazineViewer } from "@/components/school-dashboard/magazine/types"

vi.mock("@/lib/db", () => ({
  db: {
    magazineIssue: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    magazinePage: {
      findMany: vi.fn(),
      groupBy: vi.fn(),
      deleteMany: vi.fn(),
      createMany: vi.fn(),
    },
    magazineRead: {
      findMany: vi.fn(),
      upsert: vi.fn(),
    },
    $transaction: vi.fn(async (ops: unknown[]) => ops),
  },
}))
vi.mock("@/lib/s3", () => ({
  getSignedReadUrl: vi.fn(async (key: string) => `https://signed.test/${key}`),
  getObjectSize: vi.fn(async () => 1024),
  getS3Client: vi.fn(() => null),
  deleteObject: vi.fn(async () => true),
}))
vi.mock("@/lib/dispatch-notification", () => ({
  dispatchNotificationsToAudience: vi.fn(async () => ({ created: 3 })),
  resolveSchoolLang: vi.fn(async () => "en"),
}))

const mdb = vi.mocked(db, true)
const dispatch = vi.mocked(dispatchNotificationsToAudience)

const student: MagazineViewer = {
  userId: "u-student",
  schoolId: "school-a",
  role: "STUDENT",
}
const teacher: MagazineViewer = {
  userId: "u-teacher",
  schoolId: "school-a",
  role: "TEACHER",
}
const admin: MagazineViewer = {
  userId: "u-admin",
  schoolId: "school-a",
  role: "ADMIN",
}
const outsider: MagazineViewer = {
  userId: "u-other",
  schoolId: "school-b",
  role: "STUDENT",
}

const ISSUE_ID = "11111111-aaaa-bbbb-cccc-222222222222"
const prefix = `magazine/school-a/${ISSUE_ID}/`

const summaryRow = (id: string, schoolId: string, publishedAt: string) => ({
  id,
  schoolId,
  number: 4,
  title: "Issue four",
  coverKey: null,
  coverUrl: null,
  accentColor: "#6b4a2f",
  publishedAt: new Date(publishedAt),
  editorLetter: "Welcome",
  pdfKey: null,
  _count: { pages: 3 },
  pages: [{ imageKey: `${prefix}pages/1_p.jpg`, imageUrl: null }],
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
  mdb.magazinePage.groupBy.mockResolvedValue([] as never)
  mdb.magazinePage.findMany.mockResolvedValue([] as never)
  mdb.magazineRead.findMany.mockResolvedValue([] as never)
  mdb.magazineIssue.findMany.mockResolvedValue([] as never)
  mdb.$transaction.mockImplementation((async (ops: unknown[]) => ops) as never)
})

describe("tenant isolation", () => {
  beforeEach(() => {
    mdb.magazineIssue.findFirst.mockImplementation(
      scoped([summaryRow("iss-1", "school-a", "2026-12-01")]) as never
    )
  })

  it("another school's issue is not found", async () => {
    const own = await core.readIssue(student, "iss-1")
    expect(own.ok).toBe(true)
    const foreign = await core.readIssue(outsider, "iss-1")
    expect(foreign).toMatchObject({ ok: false, error: "NOT_FOUND" })
  })

  it("every read is scoped by the viewer's schoolId and to published", async () => {
    await core.readIssue(outsider, "iss-1")
    expect(mdb.magazineIssue.findFirst.mock.calls[0][0]?.where).toMatchObject({
      id: "iss-1",
      schoolId: "school-b",
      status: "PUBLISHED",
    })
    await core.readIssues(student)
    expect(mdb.magazineIssue.findMany.mock.calls[0][0]?.where).toMatchObject({
      schoolId: "school-a",
      status: "PUBLISHED",
    })
    expect(mdb.magazineRead.findMany).not.toHaveBeenCalled() // no ids, no query
  })

  it("read state and game counts are scoped by school and viewer", async () => {
    mdb.magazineIssue.findMany.mockResolvedValue([
      summaryRow("iss-1", "school-a", "2026-12-01"),
    ] as never)
    await core.readIssues(student)
    expect(mdb.magazineRead.findMany.mock.calls[0][0]?.where).toMatchObject({
      schoolId: "school-a",
      userId: "u-student",
    })
    expect(mdb.magazinePage.groupBy.mock.calls[0][0]?.where).toMatchObject({
      schoolId: "school-a",
      kind: "GAME",
    })
  })

  it("saving progress on another school's issue is refused", async () => {
    const res = await core.saveRead(outsider, "iss-1", { lastPage: 1 })
    expect(res).toMatchObject({ ok: false, error: "NOT_FOUND" })
    expect(mdb.magazineRead.upsert).not.toHaveBeenCalled()
  })

  it("a manager cannot edit, publish or delete another school's issue", async () => {
    const other: MagazineViewer = { ...admin, schoolId: "school-b" }
    expect(
      await core.updateIssue(other, "iss-1", { title: "x" })
    ).toMatchObject({ ok: false, error: "NOT_FOUND" })
    expect(await core.setIssuePublished(other, "iss-1", true)).toMatchObject({
      ok: false,
      error: "NOT_FOUND",
    })
    expect(await core.deleteIssue(other, "iss-1")).toMatchObject({
      ok: false,
      error: "NOT_FOUND",
    })
    expect(mdb.magazineIssue.update).not.toHaveBeenCalled()
    expect(mdb.magazineIssue.delete).not.toHaveBeenCalled()
  })

  it("a manager cannot reference another school's object", async () => {
    const res = await core.createIssue(admin, {
      id: ISSUE_ID,
      number: 5,
      title: "x",
      pages: [{ imageKey: `magazine/school-b/${ISSUE_ID}/pages/1_p.jpg` }],
    })
    expect(res).toMatchObject({ ok: false, error: "VALIDATION_ERROR" })
    const cover = await core.createIssue(admin, {
      id: ISSUE_ID,
      number: 5,
      title: "x",
      coverKey: "magazine/school-a/another-issue-id/cover/1_c.jpg",
    })
    expect(cover).toMatchObject({ ok: false, error: "VALIDATION_ERROR" })
    const pdf = await core.createIssue(admin, {
      id: ISSUE_ID,
      number: 5,
      title: "x",
      pdfKey: `${prefix}../../school-b/x.pdf`,
    })
    expect(pdf).toMatchObject({ ok: false, error: "VALIDATION_ERROR" })
    expect(mdb.magazineIssue.create).not.toHaveBeenCalled()
  })

  it("presign refuses an issue id that belongs to another school", async () => {
    mdb.magazineIssue.findFirst.mockResolvedValue({ id: ISSUE_ID } as never)
    const res = await core.presignMagazineUpload(admin, {
      issueId: ISSUE_ID,
      kind: "page",
      filename: "a.jpg",
      contentType: "image/jpeg",
      size: 10,
    })
    expect(res).toMatchObject({ ok: false, error: "NOT_FOUND" })
    expect(mdb.magazineIssue.findFirst.mock.calls[0][0]?.where).toMatchObject({
      id: ISSUE_ID,
      NOT: { schoolId: "school-a" },
    })
  })
})

describe("who may manage", () => {
  it("a student or teacher cannot create, update, publish, delete or upload", async () => {
    for (const viewer of [student, teacher]) {
      expect(
        await core.createIssue(viewer, { number: 1, title: "t" })
      ).toMatchObject({ ok: false, error: "FORBIDDEN" })
      expect(await core.updateIssue(viewer, "i", { title: "t" })).toMatchObject(
        {
          ok: false,
          error: "FORBIDDEN",
        }
      )
      expect(await core.setIssuePublished(viewer, "i", true)).toMatchObject({
        ok: false,
        error: "FORBIDDEN",
      })
      expect(await core.deleteIssue(viewer, "i")).toMatchObject({
        ok: false,
        error: "FORBIDDEN",
      })
      expect(await core.manageListIssues(viewer)).toMatchObject({
        ok: false,
        error: "FORBIDDEN",
      })
      expect(
        await core.presignMagazineUpload(viewer, {
          issueId: ISSUE_ID,
          kind: "pdf",
          filename: "a.pdf",
          contentType: "application/pdf",
          size: 10,
        })
      ).toMatchObject({ ok: false, error: "FORBIDDEN" })
    }
    expect(mdb.magazineIssue.create).not.toHaveBeenCalled()
    expect(mdb.magazineIssue.update).not.toHaveBeenCalled()
    expect(dispatch).not.toHaveBeenCalled()
  })

  it("an admin creates a draft in their own school, with order 0..n-1", async () => {
    mdb.magazineIssue.create.mockResolvedValue({ id: ISSUE_ID } as never)
    const res = await core.createIssue(admin, {
      id: ISSUE_ID,
      number: 5,
      title: "Issue five",
      coverKey: `${prefix}pages/1_p.jpg`,
      pages: [
        { imageKey: `${prefix}pages/2_b.jpg`, order: 7, kind: "GAME" },
        { imageKey: `${prefix}pages/1_a.jpg`, order: 2 },
      ],
    })
    expect(res).toEqual({ ok: true, data: { id: ISSUE_ID } })
    const data = mdb.magazineIssue.create.mock.calls[0][0].data as {
      schoolId: string
      createdById: string
      status: string
      pages: { create: { order: number; imageKey: string; kind: string }[] }
    }
    expect(data).toMatchObject({
      schoolId: "school-a",
      createdById: "u-admin",
      status: "DRAFT",
    })
    expect(data.pages.create.map((p) => [p.order, p.imageKey, p.kind])).toEqual(
      [
        [0, `${prefix}pages/1_a.jpg`, "PAGE"],
        [1, `${prefix}pages/2_b.jpg`, "GAME"],
      ]
    )
    expect(dispatch).not.toHaveBeenCalled()
  })

  it("a duplicate issue number is a validation error, not a 500", async () => {
    mdb.magazineIssue.create.mockRejectedValue(
      Object.assign(new Error("Unique constraint failed"), { code: "P2002" })
    )
    const res = await core.createIssue(admin, { number: 5, title: "x" })
    expect(res).toMatchObject({
      ok: false,
      error: "VALIDATION_ERROR",
      message: "number",
    })
  })
})

describe("update replaces pages in order", () => {
  it("rewrites the page set in one transaction, normalised", async () => {
    mdb.magazineIssue.findFirst.mockResolvedValue({
      id: "iss-1",
      status: "DRAFT",
      coverKey: null,
      pdfKey: null,
      pages: [],
    } as never)
    const k = (n: number) => `magazine/school-a/iss-1/pages/${n}.jpg`
    const res = await core.updateIssue(admin, "iss-1", {
      pages: [
        { imageKey: k(2), order: 40 },
        { imageKey: k(1), order: 3 },
        { imageKey: k(3), order: 3 },
      ],
    })
    expect(res.ok).toBe(true)
    expect(mdb.$transaction).toHaveBeenCalledTimes(1)
    expect(mdb.magazinePage.deleteMany).toHaveBeenCalledWith({
      where: { issueId: "iss-1", schoolId: "school-a" },
    })
    const rows = mdb.magazinePage.createMany.mock.calls[0][0].data as {
      order: number
      imageKey: string
      schoolId: string
    }[]
    expect(rows.map((r) => [r.order, r.imageKey])).toEqual([
      [0, k(1)],
      [1, k(3)],
      [2, k(2)],
    ])
    expect(rows.every((r) => r.schoolId === "school-a")).toBe(true)
  })
})

describe("publish", () => {
  const draft = { id: "iss-1", status: "DRAFT", _count: { pages: 3 } }

  it("notifies every member of the school once, with the issue link", async () => {
    mdb.magazineIssue.findFirst
      .mockResolvedValueOnce(draft as never)
      .mockResolvedValueOnce({
        id: "iss-1",
        number: 4,
        title: "Issue four",
        pages: [
          { kind: "PAGE", section: "A" },
          { kind: "GAME", section: "B" },
          { kind: "PAGE", section: "B" },
        ],
      } as never)
    const res = await core.setIssuePublished(admin, "iss-1", true)
    expect(res).toEqual({
      ok: true,
      data: { id: "iss-1", status: "PUBLISHED" },
    })
    expect(mdb.magazineIssue.update.mock.calls[0][0].data).toMatchObject({
      status: "PUBLISHED",
    })
    expect(dispatch).toHaveBeenCalledTimes(1)
    const arg = dispatch.mock.calls[0][0]
    expect(arg).toMatchObject({
      schoolId: "school-a",
      type: "magazine_issue",
      title: "Issue four",
      targetScope: "school",
      channels: ["in_app", "push"],
      metadata: {
        type: "magazine_issue",
        issueId: "iss-1",
        url: "/magazine/iss-1",
        deep_link: "/magazine/iss-1",
      },
    })
    // No explicit recipient list: the dispatcher resolves the whole school.
    expect(arg.targetUserIds).toBeUndefined()
    expect(arg.targetRole).toBeUndefined()
  })

  it("publishing on create notifies too", async () => {
    mdb.magazineIssue.create.mockResolvedValue({ id: ISSUE_ID } as never)
    mdb.magazineIssue.findFirst.mockResolvedValue({
      id: ISSUE_ID,
      number: 5,
      title: "Issue five",
      pages: [{ kind: "PAGE", section: null }],
    } as never)
    const res = await core.createIssue(admin, {
      id: ISSUE_ID,
      number: 5,
      title: "Issue five",
      pages: [{ imageKey: `${prefix}pages/1_p.jpg` }],
      publish: true,
    })
    expect(res.ok).toBe(true)
    expect(dispatch).toHaveBeenCalledTimes(1)
  })

  it("an already published issue does not notify again", async () => {
    mdb.magazineIssue.findFirst.mockResolvedValue({
      id: "iss-1",
      status: "PUBLISHED",
      _count: { pages: 3 },
    } as never)
    const res = await core.setIssuePublished(admin, "iss-1", true)
    expect(res).toMatchObject({ ok: true, data: { status: "PUBLISHED" } })
    expect(mdb.magazineIssue.update).not.toHaveBeenCalled()
    expect(dispatch).not.toHaveBeenCalled()
  })

  it("an issue with no pages cannot be published", async () => {
    mdb.magazineIssue.findFirst.mockResolvedValue({
      ...draft,
      _count: { pages: 0 },
    } as never)
    const res = await core.setIssuePublished(admin, "iss-1", true)
    expect(res).toMatchObject({ ok: false, error: "VALIDATION_ERROR" })
    expect(dispatch).not.toHaveBeenCalled()
  })

  it("a failed fan-out never fails the publish", async () => {
    mdb.magazineIssue.findFirst
      .mockResolvedValueOnce(draft as never)
      .mockResolvedValueOnce({
        id: "iss-1",
        number: 4,
        title: "Issue four",
        pages: [],
      } as never)
    dispatch.mockRejectedValueOnce(new Error("boom"))
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined)
    const res = await core.setIssuePublished(admin, "iss-1", true)
    spy.mockRestore()
    expect(res.ok).toBe(true)
  })

  it("unpublishing returns the issue to draft without notifying", async () => {
    mdb.magazineIssue.findFirst.mockResolvedValue({
      id: "iss-1",
      status: "PUBLISHED",
      _count: { pages: 3 },
    } as never)
    const res = await core.setIssuePublished(admin, "iss-1", false)
    expect(res).toEqual({ ok: true, data: { id: "iss-1", status: "DRAFT" } })
    expect(mdb.magazineIssue.update.mock.calls[0][0].data).toEqual({
      status: "DRAFT",
      publishedAt: null,
    })
    expect(dispatch).not.toHaveBeenCalled()
  })
})

describe("read progress", () => {
  beforeEach(() => {
    mdb.magazineIssue.findFirst.mockResolvedValue({
      id: "iss-1",
      _count: { pages: 8 },
    } as never)
  })

  it("upserts by (user, issue) with the school", async () => {
    const res = await core.saveRead(student, "iss-1", { lastPage: 3 })
    expect(res).toEqual({ ok: true, data: { ok: true } })
    expect(mdb.magazineRead.upsert).toHaveBeenCalledWith({
      where: { userId_issueId: { userId: "u-student", issueId: "iss-1" } },
      create: {
        schoolId: "school-a",
        userId: "u-student",
        issueId: "iss-1",
        lastPage: 3,
      },
      update: { lastPage: 3 },
    })
  })

  it("clamps to the last page and rejects a malformed body", async () => {
    await core.saveRead(student, "iss-1", { lastPage: 500 })
    expect(mdb.magazineRead.upsert.mock.calls[0][0].update).toEqual({
      lastPage: 7,
    })
    expect(
      await core.saveRead(student, "iss-1", { lastPage: "2" })
    ).toMatchObject({ ok: false, error: "VALIDATION_ERROR" })
    expect(
      await core.saveRead(student, "iss-1", { lastPage: -1 })
    ).toMatchObject({ ok: false, error: "VALIDATION_ERROR" })
  })
})

describe("issue detail", () => {
  it("signs page images, orders pages and reports the viewer's read state", async () => {
    mdb.magazineIssue.findFirst.mockResolvedValue({
      ...summaryRow("iss-1", "school-a", "2026-12-01"),
      pdfKey: `${prefix}pdf/1_orig.pdf`,
    } as never)
    mdb.magazinePage.findMany.mockResolvedValue([
      {
        id: "p0",
        order: 0,
        imageKey: `${prefix}pages/1_p.jpg`,
        imageUrl: null,
        width: 1131,
        height: 1600,
        section: "Cover",
        title: "Front",
        summary: null,
        kind: "PAGE",
      },
    ] as never)
    mdb.magazineRead.findMany.mockResolvedValue([
      { issueId: "iss-1", lastPage: 2 },
    ] as never)
    mdb.magazinePage.groupBy.mockResolvedValue([
      { issueId: "iss-1", _count: { _all: 1 } },
    ] as never)
    const res = await core.readIssue(student, "iss-1")
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.data).toMatchObject({
      id: "iss-1",
      pageCount: 3,
      gameCount: 1,
      lastPage: 2,
      isRead: true,
      pdfUrl: `https://signed.test/${prefix}pdf/1_orig.pdf`,
      coverUrl: `https://signed.test/${prefix}pages/1_p.jpg`,
    })
    expect(res.data.pages[0].imageUrl).toBe(
      `https://signed.test/${prefix}pages/1_p.jpg`
    )
    expect(mdb.magazinePage.findMany.mock.calls[0][0]).toMatchObject({
      where: { schoolId: "school-a", issueId: "iss-1" },
      orderBy: { order: "asc" },
    })
  })

  it("an unopened issue has lastPage null and isRead false", async () => {
    mdb.magazineIssue.findMany.mockResolvedValue([
      summaryRow("iss-1", "school-a", "2026-12-01"),
    ] as never)
    const res = await core.readShelf(student)
    expect(res.ok && res.data.latest).toMatchObject({
      id: "iss-1",
      lastPage: null,
      isRead: false,
    })
    expect(res.ok && res.data.archive).toEqual([])
  })
})
