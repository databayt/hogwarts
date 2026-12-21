// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import { beforeEach, describe, expect, it, vi } from "vitest"

import { db } from "@/lib/db"
import { GET } from "@/app/wa/[door]/route"

vi.mock("@/lib/db", () => ({
  db: { leadDoor: { create: vi.fn() } },
}))

const create = vi.mocked(db.leadDoor.create) as unknown as ReturnType<
  typeof vi.fn
>
const CHROME = "Mozilla/5.0 (Linux; Android 14) Chrome/120 Mobile Safari/537.36"

const call = (
  door: string,
  init: { qs?: string; headers?: Record<string, string> } = {}
) =>
  GET(
    new Request(`https://balqalam.com/wa/${door}${init.qs ?? ""}`, {
      headers: { "user-agent": CHROME, ...init.headers },
    }),
    { params: Promise.resolve({ door }) }
  )

beforeEach(() => {
  create.mockReset()
  create.mockResolvedValue({ id: "row1" })
  vi.spyOn(console, "error").mockImplementation(() => {})
  vi.spyOn(console, "warn").mockImplementation(() => {})
})

describe("GET /wa/<door>", () => {
  it("counts the click and redirects 302 to wa.me with the code in the greeting", async () => {
    const res = await call("site-contact", {
      qs: "?lang=en&utm_source=facebook",
    })
    expect(res.status).toBe(302)
    const loc = res.headers.get("location")!
    expect(loc.startsWith("https://wa.me/249919071294?text=")).toBe(true)
    const text = decodeURIComponent(loc.split("text=")[1])
    expect(text).toMatch(/Hello/)
    const code = /code: ([A-Z0-9]{6})/.exec(text)![1]
    expect(create).toHaveBeenCalledTimes(1)
    expect(create.mock.calls[0][0].data).toMatchObject({
      door: "site-contact",
      kind: "click",
      channel: "whatsapp",
      code,
      source: "facebook",
    })
    expect(res.headers.get("set-cookie")).toContain("bq_door=")
  })

  it("greets in Arabic by default", async () => {
    const res = await call("site-contact", {
      headers: { "accept-language": "ar-SD,ar;q=0.9" },
    })
    expect(decodeURIComponent(res.headers.get("location")!)).toContain("مرحبًا")
  })

  it("still redirects a bad door, counted as unknown, with no cookie", async () => {
    const res = await call("..%2F..%2Fevil.com")
    expect(res.status).toBe(302)
    expect(new URL(res.headers.get("location")!).host).toBe("wa.me")
    expect(create.mock.calls[0][0].data.door).toBe("unknown")
    expect(res.headers.get("set-cookie")).toBeNull()
  })

  it("never lets the query pick the destination", async () => {
    const res = await call("x", {
      qs: "?next=https://evil.com&to=//evil.com&url=https://evil.com",
    })
    expect(new URL(res.headers.get("location")!).origin).toBe("https://wa.me")
  })

  it("redirects a bot or prefetch without counting it", async () => {
    for (const headers of [
      { "user-agent": "WhatsApp/2.23.20" },
      { "user-agent": "facebookexternalhit/1.1" },
      { "sec-purpose": "prefetch" },
    ]) {
      const res = await call("site-contact", { headers })
      expect(res.status).toBe(302)
    }
    expect(create).not.toHaveBeenCalled()
  })

  it("still redirects when the store fails or the table is missing", async () => {
    create.mockRejectedValueOnce(new Error("boom"))
    expect((await call("site-contact")).status).toBe(302)
    create.mockRejectedValueOnce(
      Object.assign(new Error("no table"), { code: "P2021" })
    )
    const res = await call("site-contact")
    expect(res.status).toBe(302)
    expect(res.headers.get("location")).toContain("https://wa.me/")
  })

  it("keeps an earlier first touch", async () => {
    const cookie = `bq_door=${encodeURIComponent(JSON.stringify({ d: "fb-post" }))}`
    const res = await call("site-contact", { headers: { cookie } })
    expect(res.headers.get("set-cookie")).toBeNull()
  })
})
