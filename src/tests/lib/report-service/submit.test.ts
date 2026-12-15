// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from "vitest"

import { sendReport } from "@/lib/report-service/client"
import { recordFiledReport } from "@/lib/report-service/inbox"
import { submitReport } from "@/lib/report-service/submit"
import { requestUploadTicket } from "@/lib/report-service/ticket"
import type { SendOutcome } from "@/lib/report-service/types"

const { recordSupportItem } = vi.hoisted(() => ({
  recordSupportItem: vi.fn(async (_input: unknown) => "item-1"),
}))
vi.mock("@/lib/support/inbox", () => ({ recordSupportItem }))

const env = { url: "https://report.test", appId: "hogwarts", appKey: "k" }
const input = {
  description: "The timetable page never loads for my class",
  pageUrl: "https://x.balqalam.com/en/timetable",
}
const reporter = { id: "u1", email: "t@x.com", role: "TEACHER" }

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status })

beforeEach(() => {
  recordSupportItem.mockClear()
})

describe("sendReport", () => {
  it("posts with the app credentials and the forwarded ip, and maps a filed answer", async () => {
    const fetchImpl = vi.fn(async () =>
      json({
        ref: "R-1",
        status: "filed",
        issue: { number: 12, url: "https://gh/12" },
      })
    )
    const out = await sendReport(input, reporter, {
      env,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      ip: "1.2.3.4",
      tenantId: "school_1",
    })
    expect(out).toEqual({
      ok: true,
      ref: "R-1",
      status: "filed",
      issue: { number: 12, url: "https://gh/12" },
    })
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ]
    expect(url).toBe("https://report.test/v1/reports")
    const h = init.headers as Headers
    expect(h.get("x-app-id")).toBe("hogwarts")
    expect(h.get("x-app-key")).toBe("k")
    expect(h.get("x-forwarded-for")).toBe("1.2.3.4")
    expect(JSON.parse(init.body as string).tenantId).toBe("school_1")
    expect(init.signal).toBeInstanceOf(AbortSignal)
  })
  it("does not forward the 0.0.0.0 placeholder as an address", async () => {
    const fetchImpl = vi.fn(async () => json({ ref: "R", status: "received" }))
    await sendReport(input, reporter, {
      env,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      ip: "0.0.0.0",
    })
    const init = (
      fetchImpl.mock.calls[0] as unknown as [string, RequestInit]
    )[1]
    expect((init.headers as Headers).has("x-forwarded-for")).toBe(false)
  })
  it("answers received for a stored report and never invents an issue number", async () => {
    const f = vi.fn(async () =>
      json({ ref: "R-2", status: "received", issue: { number: 1, url: "u" } })
    )
    expect(
      await sendReport(input, reporter, {
        env,
        fetchImpl: f as unknown as typeof fetch,
      })
    ).toEqual({ ok: true, ref: "R-2", status: "received" })
  })
  it("never throws: network error, 5xx, 401, bad json, timeout", async () => {
    const cases: Array<typeof fetch> = [
      (async () => {
        throw new TypeError("network")
      }) as typeof fetch,
      (async () => json({}, 503)) as typeof fetch,
      (async () => json({}, 401)) as typeof fetch,
      (async () => new Response("<html>", { status: 200 })) as typeof fetch,
      (async () => {
        throw new DOMException("timeout", "TimeoutError")
      }) as typeof fetch,
    ]
    const spy = vi.spyOn(console, "error").mockImplementation(() => {})
    for (const fetchImpl of cases) {
      const out = await sendReport(input, reporter, { env, fetchImpl })
      expect(out).toEqual({ ok: false, reason: "unavailable" })
    }
    spy.mockRestore()
  })
  it("reports the missing env and a 422 distinctly", async () => {
    expect(await sendReport(input, reporter, { env: null })).toEqual({
      ok: false,
      reason: "unconfigured",
    })
    const f = (async () => json({ error: "invalid" }, 422)) as typeof fetch
    expect(await sendReport(input, reporter, { env, fetchImpl: f })).toEqual({
      ok: false,
      reason: "invalid",
    })
  })
})

describe("submitReport: one report, one road", () => {
  const ok: SendOutcome = { ok: true, ref: "R-9", status: "received" }
  const meta = { ip: "1.1.1.1", tenantId: "s1" }

  it("uses the service and never the fallback when the service answers", async () => {
    const fallback = vi.fn(async () => "legacy")
    const send = vi.fn(async () => ok)
    const out = await submitReport(
      { input, reporter, meta, fallback },
      { send, record: vi.fn(async () => {}) }
    )
    expect(out).toEqual({ via: "service", ref: "R-9" })
    expect(send).toHaveBeenCalledTimes(1)
    expect(fallback).not.toHaveBeenCalled()
  })
  it.each(["unavailable", "unconfigured"] as const)(
    "falls back exactly once when the service is %s",
    async (reason) => {
      const fallback = vi.fn(async () => "legacy")
      const send = vi.fn(
        async (): Promise<SendOutcome> => ({ ok: false, reason })
      )
      const record = vi.fn(async () => {})
      const out = await submitReport(
        { input, reporter, meta, fallback },
        { send, record }
      )
      expect(out).toEqual({ via: "fallback", result: "legacy" })
      expect(fallback).toHaveBeenCalledTimes(1)
      expect(record).not.toHaveBeenCalled()
    }
  )
  it("falls back when send itself throws", async () => {
    const fallback = vi.fn(async () => "legacy")
    const send = vi.fn(async () => {
      throw new Error("boom")
    })
    const out = await submitReport(
      { input, reporter, meta, fallback },
      { send }
    )
    expect(out.via).toBe("fallback")
    expect(fallback).toHaveBeenCalledTimes(1)
  })
  it("does not run the fallback for a body the service refuses outright (422)", async () => {
    const fallback = vi.fn(async () => "legacy")
    const send = vi.fn(
      async (): Promise<SendOutcome> => ({ ok: false, reason: "invalid" })
    )
    expect(
      await submitReport({ input, reporter, meta, fallback }, { send })
    ).toEqual({
      via: "invalid",
    })
    expect(fallback).not.toHaveBeenCalled()
  })
  it("a failing support-inbox write after the service accepted never triggers the fallback", async () => {
    const fallback = vi.fn(async () => "legacy")
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const out = await submitReport(
      { input, reporter, meta, fallback },
      {
        send: async () => ok,
        record: async () => {
          throw new Error("db down")
        },
      }
    )
    expect(out.via).toBe("service")
    expect(fallback).not.toHaveBeenCalled()
    warn.mockRestore()
  })
  it("returns the issue number of a filed report", async () => {
    const out = await submitReport(
      { input, reporter, meta, fallback: async () => "x" },
      {
        send: async () => ({
          ok: true,
          ref: "R",
          status: "filed",
          issue: { number: 77, url: "u" },
        }),
        record: async () => {},
      }
    )
    expect(out).toEqual({ via: "service", ref: "R", issueNumber: 77 })
  })
})

describe("recordFiledReport", () => {
  const filed: Extract<SendOutcome, { ok: true }> = {
    ok: true,
    ref: "R",
    status: "filed",
    issue: { number: 5, url: "u" },
  }
  it("records a filed report as the same REPORT door row the old pipeline wrote", async () => {
    await recordFiledReport({
      outcome: filed,
      input: {
        ...input,
        direction: "rtl",
        attachments: [
          {
            kind: "image",
            key: "support/s1/2026-12/a.png",
            mime: "image/png",
            size: 1,
          },
          {
            kind: "image",
            key: "uploads/hogwarts/20261215/b.png",
            mime: "image/png",
            size: 1,
          },
        ],
      },
      reporter,
      tenantId: "s1",
    })
    expect(recordSupportItem).toHaveBeenCalledTimes(1)
    expect(recordSupportItem).toHaveBeenCalledWith(
      expect.objectContaining({
        door: "REPORT",
        sourceRef: "issue:5",
        issueNumber: 5,
        schoolId: "s1",
        userId: "u1",
        senderRole: "TEACHER",
        lang: "ar",
        attachments: [
          {
            kind: "image",
            key: "support/s1/2026-12/a.png",
            mime: "image/png",
            size: 1,
          },
        ],
      })
    )
  })
  it("records nothing for a received answer (a reject looks the same)", async () => {
    await recordFiledReport({
      outcome: { ok: true, ref: "R", status: "received" },
      input,
      reporter,
      tenantId: "s1",
    })
    expect(recordSupportItem).not.toHaveBeenCalled()
  })
})

describe("requestUploadTicket", () => {
  const file = { contentType: "image/png", size: 1000 }
  it("maps the service ticket to the presign shape", async () => {
    const f = vi.fn(async () =>
      json(
        {
          url: "https://report.test/v1/uploads/put/k?sig=1",
          key: "uploads/hogwarts/20261215/a.png",
          expiresIn: 900,
        },
        201
      )
    )
    const out = await requestUploadTicket(file, {
      env,
      fetchImpl: f as unknown as typeof fetch,
    })
    expect(out).toEqual({
      ok: true,
      presignedUrl: "https://report.test/v1/uploads/put/k?sig=1",
      key: "uploads/hogwarts/20261215/a.png",
      expiresIn: 900,
    })
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe("https://report.test/v1/uploads/ticket")
    expect(JSON.parse(init.body as string)).toEqual(file)
  })
  it("is not ok when unconfigured, refused, down, or the key is not ours", async () => {
    expect(await requestUploadTicket(file, { env: null })).toEqual({
      ok: false,
    })
    for (const f of [
      (async () => json({}, 415)) as typeof fetch,
      (async () => json({}, 503)) as typeof fetch,
      (async () => {
        throw new Error("down")
      }) as typeof fetch,
      (async () =>
        json(
          { url: "u", key: "support/s/2026-12/a.png" },
          201
        )) as typeof fetch,
    ]) {
      expect(await requestUploadTicket(file, { env, fetchImpl: f })).toEqual({
        ok: false,
      })
    }
  })
})
