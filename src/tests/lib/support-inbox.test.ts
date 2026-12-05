// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
// @vitest-environment node

import { afterEach, describe, expect, it, vi } from "vitest"

import {
  checkInboxToken,
  inboxPatchSchema,
  inboxQuerySchema,
  recordSupportItem,
  schoolDomainFromHost,
} from "@/lib/support/inbox"

vi.mock("@/lib/db", () => ({ db: {} }))

const req = (auth?: string) =>
  new Request("http://x", { headers: auth ? { authorization: auth } : {} })

afterEach(() => vi.unstubAllEnvs())

describe("checkInboxToken", () => {
  it("is unconfigured without the env", () => {
    vi.stubEnv("SUPPORT_INBOX_TOKEN", "")
    expect(checkInboxToken(req("Bearer x"))).toBe("unconfigured")
  })
  it("accepts the token, trimming the env newline", () => {
    vi.stubEnv("SUPPORT_INBOX_TOKEN", "secret\n")
    expect(checkInboxToken(req("Bearer secret"))).toBe("ok")
  })
  it("refuses a wrong, short or missing token", () => {
    vi.stubEnv("SUPPORT_INBOX_TOKEN", "secret")
    expect(checkInboxToken(req("Bearer secreT"))).toBe("unauthorized")
    expect(checkInboxToken(req("Bearer s"))).toBe("unauthorized")
    expect(checkInboxToken(req())).toBe("unauthorized")
  })
})

describe("schemas", () => {
  it("clamps limit and defaults to 100", () => {
    expect(inboxQuerySchema.parse({}).limit).toBe(100)
    expect(inboxQuerySchema.safeParse({ limit: "500" }).success).toBe(false)
    expect(inboxQuerySchema.safeParse({ since: "nope" }).success).toBe(false)
  })
  it("accepts a lowercase status and rejects an empty patch", () => {
    expect(inboxPatchSchema.parse({ id: "a", status: "done" }).status).toBe(
      "DONE"
    )
    expect(inboxPatchSchema.safeParse({ id: "a" }).success).toBe(false)
    expect(inboxPatchSchema.safeParse({ id: "a", status: "x" }).success).toBe(
      false
    )
  })
})

describe("schoolDomainFromHost", () => {
  it("takes the subdomain only", () => {
    expect(schoolDomainFromHost("alabidae.balqalam.com")).toBe("alabidae")
    expect(schoolDomainFromHost("balqalam.com")).toBeNull()
    expect(schoolDomainFromHost("www.balqalam.com")).toBeNull()
    expect(schoolDomainFromHost("localhost:3000")).toBeNull()
  })
})

describe("recordSupportItem", () => {
  it("never throws when the db is broken", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    await expect(
      recordSupportItem({ door: "WHATSAPP", sourceRef: "wa:1", text: "hi" })
    ).resolves.toBeNull()
  })
})
