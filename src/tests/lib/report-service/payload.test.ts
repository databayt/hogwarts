// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
// @vitest-environment node

import { describe, expect, it } from "vitest"

import { sanitizeContext } from "@/lib/report-service/client-context"
import { readServiceEnv } from "@/lib/report-service/config"
import { serviceEvidenceKeys } from "@/lib/report-service/evidence"
import { safePath } from "@/lib/report-service/paths"
import {
  buildServiceBody,
  cleanPageUrl,
  hasVisualEvidence,
} from "@/lib/report-service/payload"

const reporter = { id: "u1", email: "a@school.com", role: "TEACHER" }
const base = {
  description: "  The grades page shows an empty table after I save  ",
  pageUrl: "https://alabidae.balqalam.com/ar/grades?token=SECRET#frag",
  viewport: "390x844",
  direction: "rtl",
  browser: "Mozilla/5.0 test",
  locale: "ar",
}

describe("readServiceEnv", () => {
  const full = {
    REPORT_SERVICE_URL: " https://report.databayt.org/\n",
    REPORT_APP_ID: " hogwarts\n",
    REPORT_APP_KEY: "key\n",
  }
  it("trims every read and drops the trailing slash", () => {
    expect(readServiceEnv(full)).toEqual({
      url: "https://report.databayt.org",
      appId: "hogwarts",
      appKey: "key",
    })
  })
  it("is null when anything is missing or the url is not https", () => {
    expect(readServiceEnv({ ...full, REPORT_APP_KEY: " " })).toBeNull()
    expect(readServiceEnv({})).toBeNull()
    expect(
      readServiceEnv({
        ...full,
        REPORT_SERVICE_URL: "http://report.example.com",
      })
    ).toBeNull()
    expect(
      readServiceEnv({ ...full, REPORT_SERVICE_URL: "http://localhost:8787" })
    ).not.toBeNull()
    expect(
      readServiceEnv({ ...full, REPORT_SERVICE_URL: "not a url" })
    ).toBeNull()
  })
})

describe("paths carry no secrets", () => {
  it("drops query, fragment and credentials", () => {
    expect(safePath("/ar/new-password?token=abc123#x")).toBe("/ar/new-password")
    expect(safePath("https://u:p@h.com/en/a/b?q=1")).toBe("/en/a/b")
    expect(safePath("/ar/x;jsessionid=9")).toBe("/ar/x")
  })
  it("masks a segment that looks like a token", () => {
    const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.c2lnbmF0dXJlMTIz"
    expect(safePath(`/verify/${jwt}`)).toBe("/verify/:token")
    expect(safePath(`/reset/${"a1".repeat(30)}`)).toBe("/reset/:token")
    expect(safePath("/ar/students/cmabc123def456ghi789jkl01")).toBe(
      "/ar/students/cmabc123def456ghi789jkl01"
    )
  })
  it("cleans the page url to origin + path", () => {
    expect(cleanPageUrl(base.pageUrl)).toBe(
      "https://alabidae.balqalam.com/ar/grades"
    )
    expect(cleanPageUrl("javascript:alert(1)")).toBe("")
  })
})

describe("evidence keys", () => {
  it("keeps only the service's own keys, deduped, at most five", () => {
    const keys = Array.from(
      { length: 7 },
      (_, i) => `uploads/hogwarts/20261215/k${i}.png`
    )
    const out = serviceEvidenceKeys([
      { kind: "image", key: "support/sch/2026-12/a.png" },
      { kind: "image", key: keys[0] },
      { kind: "image", key: keys[0] },
      "uploads/other-app/20261215/x.png",
      { key: "uploads/hogwarts/../../etc/passwd" },
      ...keys.slice(1).map((key) => ({ kind: "image", key })),
    ])
    expect(out).toEqual(keys.slice(0, 5))
  })
  it("never sends S3 fallback keys", () => {
    expect(
      serviceEvidenceKeys([{ kind: "image", key: "support/sch/2026-12/a.png" }])
    ).toEqual([])
    expect(serviceEvidenceKeys(undefined)).toEqual([])
  })
  it("sends evidence only for a signed-in reporter", () => {
    const attachments = [
      { kind: "image", key: "uploads/hogwarts/20261215/a.png" },
    ]
    expect(
      buildServiceBody({ ...base, attachments }, reporter).evidence
    ).toEqual(["uploads/hogwarts/20261215/a.png"])
    expect(
      buildServiceBody({ ...base, attachments }, null).evidence
    ).toBeUndefined()
  })
  it("says whether a picture or recording is attached", () => {
    expect(hasVisualEvidence([{ kind: "image" }])).toBe(true)
    expect(hasVisualEvidence([{ kind: "video" }])).toBe(true)
    expect(hasVisualEvidence([{ kind: "audio" }])).toBe(false)
    expect(hasVisualEvidence(undefined)).toBe(false)
  })
})

describe("buildServiceBody", () => {
  it("maps the dialog fields and the session identity", () => {
    const body = buildServiceBody(base, reporter, { tenantId: "school_1" })
    expect(body).toMatchObject({
      description: "The grades page shows an empty table after I save",
      pageUrl: "https://alabidae.balqalam.com/ar/grades",
      route: "/ar/grades",
      tenantId: "school_1",
      reporter: { id: "u1", email: "a@school.com", role: "TEACHER" },
      locale: "ar",
      dir: "rtl",
      viewport: "390x844",
      userAgent: "Mozilla/5.0 test",
    })
    expect(JSON.stringify(body)).not.toContain("SECRET")
  })
  it("omits the category nobody chose, keeps a valid one", () => {
    expect(buildServiceBody(base, reporter)).not.toHaveProperty("category")
    expect(
      buildServiceBody({ ...base, category: "slow" }, reporter).category
    ).toBe("slow")
    expect(
      buildServiceBody({ ...base, category: "nonsense" }, reporter)
    ).not.toHaveProperty("category")
  })
  it("sends the captcha token only for an anonymous reporter, with no reporter object", () => {
    const anon = buildServiceBody({ ...base, captchaToken: "tok" }, null)
    expect(anon.turnstileToken).toBe("tok")
    expect(anon).not.toHaveProperty("reporter")
    expect(
      buildServiceBody({ ...base, captchaToken: "tok" }, reporter)
    ).not.toHaveProperty("turnstileToken")
  })
  it("drops a bad viewport such as the phone's 0x0", () => {
    expect(
      buildServiceBody({ ...base, viewport: "0x0" }, reporter)
    ).not.toHaveProperty("viewport")
  })
  it("assumes the android surface for a phone body with no context", () => {
    const body = buildServiceBody({ ...base, context: undefined }, reporter, {
      defaultSurface: "android",
    })
    expect(body.context).toEqual({ surface: "android" })
    const own = buildServiceBody(
      { ...base, context: { surface: "ios" } },
      reporter,
      {
        defaultSurface: "android",
      }
    )
    expect(own.context).toEqual({ surface: "ios" })
  })
  it("passes a clean context, console errors and the digest through", () => {
    const body = buildServiceBody(
      {
        ...base,
        consoleErrors: ["TypeError: x is undefined", 5, "  "],
        context: {
          surface: "pwa",
          build: "abc1234",
          screen: "390x844",
          pixelRatio: 3,
          touch: true,
          online: false,
          connection: "4g",
          sincePageLoadSec: 41.6,
          timeZone: "Africa/Khartoum",
          digest: "1234567890",
          lastPages: ["/ar/a?x=1", "/ar/b"],
          failedRequests: [
            {
              method: "post",
              path: "/api/x?token=s",
              status: 500,
              requestId: "9abc-KHR",
            },
            { path: "/api/y", status: 99999 },
          ],
        },
      },
      reporter
    )
    expect(body.consoleErrors).toEqual(["TypeError: x is undefined"])
    expect(body.appVersion).toBe("abc1234")
    expect(body.context).toEqual({
      surface: "pwa",
      build: "abc1234",
      screen: "390x844",
      pixelRatio: 3,
      touch: true,
      online: false,
      connection: "4g",
      sincePageLoadSec: 42,
      timeZone: "Africa/Khartoum",
      digest: "1234567890",
      lastPages: ["/ar/a", "/ar/b"],
      failedRequests: [
        { method: "POST", path: "/api/x", status: 500, requestId: "9abc-KHR" },
      ],
    })
  })
  it("drops malformed context fields instead of failing", () => {
    expect(
      sanitizeContext({
        surface: "toaster",
        pixelRatio: "3",
        screen: "wide",
        os: "x".repeat(100),
        lastPages: "nope",
        digest: "has space",
      })
    ).toEqual({})
  })
})
