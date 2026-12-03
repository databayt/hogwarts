// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
//
// /api/mobile/magazine/*: no bearer token, no data; and the wire shape.

import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { db } from "@/lib/db"
import { POST as markRead } from "@/app/api/mobile/magazine/issues/[issueId]/read/route"
import { GET as detail } from "@/app/api/mobile/magazine/issues/[issueId]/route"
import { GET as list } from "@/app/api/mobile/magazine/route"

const auth = vi.hoisted(() => ({ ok: false }))

// The shared bearer check has its own tests; here it is a switch.
vi.mock("@/app/api/mobile/lib/authenticate", async () => {
  const { NextResponse } = await import("next/server")
  return {
    authenticate: vi.fn(async (request: Request) =>
      auth.ok && request.headers.get("Authorization")
        ? {
            userId: "u-1",
            email: "u1@example.test",
            schoolId: "school-a",
            role: "STUDENT",
          }
        : NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    ),
    isAuthError: (value: unknown) => value instanceof NextResponse,
  }
})
vi.mock("@/lib/db", () => ({
  db: {
    magazineIssue: { findFirst: vi.fn(), findMany: vi.fn() },
    magazinePage: { findMany: vi.fn(), groupBy: vi.fn() },
    magazineRead: { findMany: vi.fn(), upsert: vi.fn() },
  },
}))
vi.mock("@/lib/s3", () => ({
  getSignedReadUrl: vi.fn(async (key: string) => `https://signed.test/${key}`),
  getObjectSize: vi.fn(),
  getS3Client: vi.fn(),
  deleteObject: vi.fn(),
}))
vi.mock("@/lib/dispatch-notification", () => ({
  dispatchNotificationsToAudience: vi.fn(),
  resolveSchoolLang: vi.fn(),
}))

const url = "http://localhost/api/mobile/magazine"
const get = () => new NextRequest(url)
const post = (body: unknown = {}) =>
  new NextRequest(url, { method: "POST", body: JSON.stringify(body) })
const ctx = { params: Promise.resolve({ issueId: "iss-1" }) }

describe("mobile magazine routes: auth", () => {
  beforeEach(() => {
    auth.ok = false
  })

  it("401 without a token", async () => {
    const responses = await Promise.all([
      list(get()),
      detail(get(), ctx),
      markRead(post(), ctx),
    ])
    for (const r of responses) {
      expect(r.status).toBe(401)
      expect(await r.json()).toEqual({ error: "Unauthorized" })
    }
  })
})

describe("mobile magazine routes: wire shape", () => {
  const mdb = vi.mocked(db, true)
  const headers = { Authorization: "Bearer good", "X-School-Id": "school-a" }

  beforeEach(() => {
    vi.clearAllMocks()
    auth.ok = true
    mdb.magazinePage.groupBy.mockResolvedValue([] as never)
    mdb.magazineRead.findMany.mockResolvedValue([] as never)
  })

  it("GET /magazine → { issues } in camelCase", async () => {
    mdb.magazineIssue.findMany.mockResolvedValue([
      {
        id: "iss-1",
        number: 4,
        title: "Issue four",
        coverKey: null,
        coverUrl: "https://img.test/c.jpg",
        accentColor: "#6b4a2f",
        publishedAt: new Date("2026-12-01T08:00:00Z"),
        _count: { pages: 8 },
        pages: [],
      },
    ] as never)
    const res = await list(new NextRequest(url, { headers }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      issues: [
        {
          id: "iss-1",
          number: 4,
          title: "Issue four",
          coverUrl: "https://img.test/c.jpg",
          accentColor: "#6b4a2f",
          publishedAt: "2026-12-01T08:00:00.000Z",
          pageCount: 8,
          gameCount: 0,
          lastPage: null,
          isRead: false,
        },
      ],
    })
  })

  it("GET /issues/:id → 404 for an issue that is not there", async () => {
    mdb.magazineIssue.findFirst.mockResolvedValue(null as never)
    const res = await detail(new NextRequest(url, { headers }), ctx)
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: "NOT_FOUND" })
  })

  it("POST /issues/:id/read → 400 on a bad body, { ok: true } on a good one", async () => {
    mdb.magazineIssue.findFirst.mockResolvedValue({
      id: "iss-1",
      _count: { pages: 8 },
    } as never)
    const bad = await markRead(
      new NextRequest(url, {
        method: "POST",
        headers,
        body: JSON.stringify({ lastPage: "x" }),
      }),
      ctx
    )
    expect(bad.status).toBe(400)
    expect(await bad.json()).toEqual({ error: "VALIDATION_ERROR" })
    const good = await markRead(
      new NextRequest(url, {
        method: "POST",
        headers,
        body: JSON.stringify({ lastPage: 2 }),
      }),
      ctx
    )
    expect(good.status).toBe(200)
    expect(await good.json()).toEqual({ ok: true })
  })
})
