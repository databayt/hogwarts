// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
//
// /api/mobile/podcast/*: no bearer token, no data.

import { NextRequest } from "next/server"
import { describe, expect, it, vi } from "vitest"

import { POST as progress } from "@/app/api/mobile/podcast/episodes/[episodeId]/progress/route"
import { GET as episode } from "@/app/api/mobile/podcast/episodes/[episodeId]/route"
import { GET as library } from "@/app/api/mobile/podcast/library/route"
import { GET as home } from "@/app/api/mobile/podcast/route"
import { POST as follow } from "@/app/api/mobile/podcast/shows/[showId]/follow/route"
import { GET as show } from "@/app/api/mobile/podcast/shows/[showId]/route"

vi.mock("@/app/api/mobile/auth/jwt", () => ({
  verifyToken: vi.fn(async () => {
    throw new Error("bad token")
  }),
}))
vi.mock("@/lib/db", () => ({ db: {} }))
vi.mock("@/lib/s3", () => ({
  getSignedReadUrl: vi.fn(),
  getObjectSize: vi.fn(),
  getS3Client: vi.fn(),
  deleteObject: vi.fn(),
}))
vi.mock("@/lib/dispatch-notification", () => ({
  dispatchNotificationsToAudience: vi.fn(),
  resolveSchoolLang: vi.fn(),
}))

const url = "http://localhost/api/mobile/podcast"
const get = () => new NextRequest(url)
const post = () =>
  new NextRequest(url, { method: "POST", body: JSON.stringify({}) })

describe("mobile podcast routes: auth", () => {
  it("401 without a token", async () => {
    const showCtx = { params: Promise.resolve({ showId: "s1" }) }
    const epCtx = { params: Promise.resolve({ episodeId: "e1" }) }
    const responses = await Promise.all([
      home(get()),
      library(get()),
      show(get(), showCtx),
      episode(get(), epCtx),
      follow(post(), showCtx),
      progress(post(), epCtx),
    ])
    for (const r of responses) {
      expect(r.status).toBe(401)
      expect(await r.json()).toEqual({ error: "Unauthorized" })
    }
  })

  it("401 on a malformed token", async () => {
    const res = await home(
      new NextRequest(url, { headers: { Authorization: "Bearer nonsense" } })
    )
    expect(res.status).toBe(401)
  })
})
