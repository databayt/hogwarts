// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import { describe, expect, it } from "vitest"

import { doorNumber, SITE_WHATSAPP } from "@/lib/doors/config"
import {
  firstTouchFromParams,
  greeting,
  isBotOrPrefetch,
  isShortCode,
  mergeAttribution,
  normalizeDoor,
  openLeads,
  parseFirstTouch,
  serializeFirstTouch,
  shortCode,
  summarizeDoors,
  waLink,
  weekStart,
  type DoorRow,
} from "@/lib/doors/pure"

describe("normalizeDoor", () => {
  it("accepts lowercase slugs and lowercases", () => {
    expect(normalizeDoor("site-contact")).toBe("site-contact")
    expect(normalizeDoor("  Site-Footer ")).toBe("site-footer")
  })
  it("rejects bad names", () => {
    for (const bad of [
      "",
      "a b",
      "a_b",
      "-a",
      "a--b",
      "a/b",
      "../x",
      "//evil.com",
      "x".repeat(41),
      null,
      5,
    ])
      expect(normalizeDoor(bad)).toBeNull()
    expect(normalizeDoor("x".repeat(40))).toBe("x".repeat(40))
  })
})

describe("shortCode", () => {
  it("is 6 unambiguous characters", () => {
    const c = shortCode()
    expect(isShortCode(c)).toBe(true)
    expect(c).toMatch(/^[2-9A-HJKMNP-Z]{6}$/)
  })
  it("is deterministic for given bytes", () => {
    expect(shortCode(new Uint8Array([0, 1, 2, 3, 4, 5]))).toBe("234567")
  })
  it("recognises only real codes", () => {
    expect(isShortCode("ABC1O0")).toBe(false)
    expect(isShortCode("abcdef")).toBe(false)
  })
})

describe("first touch", () => {
  it("reads door and the social utm tags", () => {
    const p = new URLSearchParams(
      "door=Fb-Post&utm_source=Facebook&utm_medium=social&utm_campaign=ramadan"
    )
    expect(firstTouchFromParams(p)).toEqual({
      door: "fb-post",
      source: "facebook",
      medium: "social",
      campaign: "ramadan",
    })
  })
  it("derives a door from utm when none is given", () => {
    expect(
      firstTouchFromParams(
        new URLSearchParams("utm_source=facebook&utm_campaign=ramadan")
      )?.door
    ).toBe("facebook-ramadan")
    expect(
      firstTouchFromParams(new URLSearchParams("utm_source=tiktok"))?.door
    ).toBe("tiktok")
  })
  it("returns null with no tags and drops junk values", () => {
    expect(firstTouchFromParams(new URLSearchParams("a=1"))).toBeNull()
    expect(
      firstTouchFromParams(new URLSearchParams("utm_source=<script>"))
    ).toBeNull()
  })
  it("round-trips through the cookie and re-validates it", () => {
    const t = { door: "fb-post", source: "facebook" }
    expect(parseFirstTouch(serializeFirstTouch(t))).toEqual(t)
    expect(parseFirstTouch("garbage")).toBeNull()
    expect(
      parseFirstTouch(
        encodeURIComponent(JSON.stringify({ d: "Bad Door!", s: "x y" }))
      )
    ).toBeNull()
    expect(parseFirstTouch(undefined)).toBeNull()
  })
})

describe("mergeAttribution", () => {
  it("keeps the first-touch door and utm; the surface becomes the page", () => {
    expect(
      mergeAttribution({
        first: { door: "fb-post", campaign: "ramadan", source: "facebook" },
        door: "site-contact-form",
      })
    ).toEqual({
      door: "fb-post",
      source: "facebook",
      medium: undefined,
      campaign: "ramadan",
      page: "site-contact-form",
    })
  })
  it("falls back to the explicit door, then to unknown", () => {
    expect(mergeAttribution({ door: "site-contact" }).door).toBe("site-contact")
    expect(mergeAttribution({ first: { campaign: "x" } }).door).toBe("unknown")
    expect(mergeAttribution({ door: "Bad Door" }).door).toBe("unknown")
  })
})

describe("isBotOrPrefetch", () => {
  const h = (o: Record<string, string>) => new Headers(o)
  const chrome =
    "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36"
  it("lets real browsers through", () => {
    expect(isBotOrPrefetch(h({ "user-agent": chrome }))).toBe(false)
  })
  it("skips crawlers, unfurlers, empty agents, HEAD and prefetches", () => {
    expect(isBotOrPrefetch(h({}))).toBe(true)
    expect(isBotOrPrefetch(h({ "user-agent": "WhatsApp/2.23.20" }))).toBe(true)
    expect(
      isBotOrPrefetch(h({ "user-agent": "facebookexternalhit/1.1" }))
    ).toBe(true)
    expect(isBotOrPrefetch(h({ "user-agent": "Googlebot/2.1" }))).toBe(true)
    expect(isBotOrPrefetch(h({ "user-agent": chrome }), "HEAD")).toBe(true)
    expect(
      isBotOrPrefetch(h({ "user-agent": chrome, "sec-purpose": "prefetch" }))
    ).toBe(true)
  })
})

describe("link and number", () => {
  it("builds only a wa.me link with an encoded greeting", () => {
    const u = waLink("249919071294", greeting("en", "ABC234"))
    expect(u.startsWith("https://wa.me/249919071294?text=")).toBe(true)
    expect(decodeURIComponent(u)).toContain("ABC234")
    expect(decodeURIComponent(waLink("1", greeting("ar", "ABC234")))).toContain(
      "الرمز: ABC234"
    )
  })
  it("takes the number from one setting, falling back to the site's", () => {
    expect(doorNumber("+250 727 705 648")).toBe("250727705648")
    expect(doorNumber(undefined)).toBe(SITE_WHATSAPP)
    expect(doorNumber("evil.com/x")).toBe(SITE_WHATSAPP)
  })
})

const row = (o: Partial<DoorRow> & { id: string }): DoorRow => ({
  door: "d1",
  kind: "lead",
  createdAt: new Date("2026-12-16T10:00:00Z"),
  firstAnsweredAt: null,
  stage: "none",
  ...o,
})

describe("summary", () => {
  it("finds the Monday of a week", () => {
    expect(weekStart(new Date("2026-12-20T23:00:00Z"))).toBe("2026-12-14") // Sunday
    expect(weekStart(new Date("2026-12-14T00:00:00Z"))).toBe("2026-12-14")
  })
  it("counts per door per week", () => {
    const rows = [
      row({ id: "1", kind: "click" }),
      row({ id: "2", kind: "click" }),
      row({ id: "3", firstAnsweredAt: new Date("2026-12-16T11:00:00Z") }),
      row({ id: "4" }),
      row({ id: "5", stage: "trial" }),
      row({ id: "6", stage: "paid", firstAnsweredAt: new Date() }),
      row({ id: "7", door: "d2", createdAt: new Date("2026-12-22T10:00:00Z") }),
    ]
    const s = summarizeDoors(rows)
    expect(s[0]).toMatchObject({
      door: "d2",
      week: "2026-12-21",
      leads: 1,
      notAnswered: 1,
    })
    expect(s[1]).toEqual({
      door: "d1",
      week: "2026-12-14",
      clicks: 2,
      leads: 4,
      answered: 2,
      notAnswered: 2,
      trials: 2,
      paid: 1,
    })
  })
  it("lists open leads as id, door and age only, oldest first", () => {
    const now = new Date("2026-12-16T12:00:00Z")
    const open = openLeads(
      [
        row({ id: "a", createdAt: new Date("2026-12-16T11:30:00Z") }),
        row({ id: "b", createdAt: new Date("2026-12-16T10:00:00Z") }),
        row({ id: "c", firstAnsweredAt: now }),
        row({ id: "d", kind: "click" }),
      ],
      now
    )
    expect(open).toEqual([
      { id: "b", door: "d1", ageMinutes: 120 },
      { id: "a", door: "d1", ageMinutes: 30 },
    ])
  })
})
