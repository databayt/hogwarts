// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
// @vitest-environment node

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { buildBody } from "@/lib/report/pipeline"
import { reportSchema } from "@/lib/report/schema"
import { isSupportEvidenceKey } from "@/lib/support/evidence"
import { presignUpload } from "@/lib/upload/presign"
import { GET } from "@/app/api/support/inbox/route"

const { signedRead, findMany } = vi.hoisted(() => ({
  signedRead: vi.fn(),
  findMany: vi.fn(),
}))

vi.mock("@/lib/db", () => ({ db: { supportItem: { findMany } } }))
vi.mock("@/lib/s3", () => ({
  getS3Client: () => ({}),
  getSignedReadUrl: (...a: unknown[]) => signedRead(...a),
  putObject: vi.fn(),
}))
vi.mock("@aws-sdk/s3-request-presigner", () => ({
  getSignedUrl: async () => "https://s3.example/put?sig=1",
}))
vi.mock("@/components/lumos/lib/quota", () => ({
  checkSchoolVideoQuota: async () => ({ allowed: true }),
}))

beforeEach(() => {
  vi.stubEnv("AWS_S3_BUCKET", "bucket")
  vi.stubEnv("SUPPORT_INBOX_TOKEN", "secret")
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.clearAllMocks()
})

const mint = (contentType: unknown, size: unknown, schoolId = "sch1") =>
  presignUpload({
    kind: "support_evidence",
    schoolId,
    filename: "a.png",
    contentType,
    size,
  })

describe("support_evidence presign", () => {
  it("accepts the allowlisted MIME types", async () => {
    for (const t of [
      "image/png",
      "image/heic",
      "video/quicktime",
      "audio/webm",
      "audio/wav",
    ]) {
      expect((await mint(t, 1000)).ok).toBe(true)
    }
  })

  it("refuses other MIME types", async () => {
    for (const t of ["application/pdf", "image/svg+xml", "text/html"]) {
      const out = await mint(t, 1000)
      expect(out.ok).toBe(false)
    }
  })

  it("caps by family: image 10MB, audio 20MB, video 100MB", async () => {
    const MB = 1024 * 1024
    expect((await mint("image/png", 10 * MB)).ok).toBe(true)
    expect((await mint("image/png", 10 * MB + 1)).ok).toBe(false)
    expect((await mint("audio/webm", 20 * MB)).ok).toBe(true)
    expect((await mint("audio/webm", 20 * MB + 1)).ok).toBe(false)
    expect((await mint("video/mp4", 100 * MB)).ok).toBe(true)
    expect((await mint("video/mp4", 100 * MB + 1)).ok).toBe(false)
  })

  it("keys sit under support/<school|platform>/<yyyy-mm>/ with a random name and no URL", async () => {
    const a = await mint("image/png", 10)
    const b = await mint("image/png", 10, null as unknown as string)
    expect(a.ok && b.ok).toBe(true)
    if (a.ok && b.ok) {
      expect(a.key).toMatch(/^support\/sch1\/\d{4}-\d{2}\/[0-9a-f-]{36}\.png$/)
      expect(b.key).toMatch(/^support\/platform\//)
      expect(isSupportEvidenceKey(a.key)).toBe(true)
      expect(a.finalUrl).toBe("")
    }
  })
})

describe("report attachments", () => {
  const base = {
    description: "the page is broken when I press save",
    pageUrl: "https://a.balqalam.com/ar/x",
  }
  const good = {
    kind: "image",
    key: "support/sch1/2026-12/abc.png",
    mime: "image/png",
    size: 10,
  }

  it("accepts keys under support/ and at most five", () => {
    expect(
      reportSchema.safeParse({ ...base, attachments: [good] }).success
    ).toBe(true)
    expect(
      reportSchema.safeParse({ ...base, attachments: Array(6).fill(good) })
        .success
    ).toBe(false)
  })

  it("rejects foreign, traversal and URL keys and unknown kinds", () => {
    for (const key of [
      "stream/sch1/video/x.mp4",
      "payment-proof/sch1/x/1.png",
      "support/../stream/x/2026-12/a.png",
      "https://bucket.s3.amazonaws.com/support/sch1/2026-12/a.png",
      "support/sch1/2026-12/",
    ]) {
      expect(
        reportSchema.safeParse({
          ...base,
          attachments: [{ ...good, key }],
        }).success
      ).toBe(false)
    }
    expect(
      reportSchema.safeParse({
        ...base,
        attachments: [{ ...good, kind: "exe" }],
      }).success
    ).toBe(false)
  })

  it("keeps keys and URLs out of the public issue body", () => {
    const input = reportSchema.parse({
      ...base,
      attachments: [good, { ...good, key: "support/sch1/2026-12/b.png" }],
    })
    const body = buildBody(
      input,
      {
        kind: "authenticated",
        userId: "user12345678",
        role: "ADMIN",
        emailVerified: true,
        accountAgeDays: 30,
        isSuspended: false,
        ipHash: "h",
        isTeam: false,
      },
      null,
      {
        bucket: "verified-report",
        score: 80,
        breakdown: {},
        labels: [],
      } as never
    )
    expect(body).toContain("📎 2 attachments (support inbox)")
    expect(body).not.toContain("support/")
    expect(body).not.toContain("abc.png")
    expect(body).not.toMatch(/https?:\/\/[^\s`]*(s3|amazonaws)/)
  })

  it("omits the line for anonymous reporters", () => {
    const input = reportSchema.parse({ ...base, attachments: [{ ...good }] })
    const body = buildBody(input, { kind: "anonymous", ipHash: "h" }, null, {
      bucket: "verified-report",
      score: 80,
      breakdown: {},
      labels: [],
    } as never)
    expect(body).not.toContain("📎")
  })
})

describe("GET /api/support/inbox attachments", () => {
  it("adds a presigned url per attachment and keeps the other fields", async () => {
    signedRead.mockResolvedValue("https://s3.example/get?sig=2")
    findMany.mockResolvedValue([
      {
        id: "i1",
        schoolId: "sch1",
        door: "REPORT",
        senderRole: "ADMIN",
        lang: "ar",
        text: "hello",
        attachments: [
          {
            kind: "image",
            key: "support/sch1/2026-12/a.png",
            mime: "image/png",
            size: 10,
          },
          { kind: "image", mime: "image/png" }, // no key
        ],
        status: "NEW",
        caseId: null,
        issueNumber: 5,
        sourceRef: "issue:5",
        createdAt: new Date("2026-12-01T00:00:00Z"),
        updatedAt: new Date("2026-12-01T00:00:00Z"),
        school: { domain: "alabidae" },
      },
    ])
    const res = await GET(
      new Request("http://x/api/support/inbox", {
        headers: { authorization: "Bearer secret" },
      })
    )
    const json = await res.json()
    const item = json.items[0]
    expect(item.attachments[0]).toEqual({
      kind: "image",
      key: "support/sch1/2026-12/a.png",
      mime: "image/png",
      size: 10,
      url: "https://s3.example/get?sig=2",
    })
    expect(item.attachments[1].url).toBe("")
    expect(signedRead).toHaveBeenCalledTimes(1)
    expect(signedRead.mock.calls[0][1]).toBe(900)
    expect(item.schoolDomain).toBe("alabidae")
    expect(item.door).toBe("report")
    expect(item.status).toBe("new")
  })
})
