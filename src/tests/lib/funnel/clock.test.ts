import { describe, expect, it } from "vitest"

import {
  failureBrake,
  gapAfter,
  isQuiet,
  lastLineSend,
  lineStep,
  localStep,
  nextVersion,
  parseClockConfig,
  type ClockConfig,
} from "@/lib/funnel/clock"
import { cohortInfo, nextCohortAction } from "@/lib/funnel/cohort"
import type { Proposal } from "@/lib/funnel/proposal"
import { JITTER_MAX_MS, JITTER_MIN_MS, type LineReceipt } from "@/lib/funnel/send-gate"
import type { LedgerRow } from "@/lib/funnel/waves"

const tz = "Africa/Khartoum"
const config: ClockConfig = {
  on: true,
  stockFloor: 20,
  digestEvery: 10,
  pauseMinutes: 60,
  dailyCap: 10,
  quietStart: "20:00",
  quietEnd: "09:00",
}
// The body GET /api/sales/line really returned on 2026-12-17.
const line = {
  paused: false,
  dailyCap: 10,
  quietStart: "09:00",
  quietEnd: "20:00",
  tz,
  stoppedWaves: [],
  instance: "balqalam-sales",
  sentToday: 0,
}
const noon = new Date("2026-12-18T10:00:00Z") // 12:00 Khartoum
const doc = {
  config: {
    brands: { hogwarts: { networks: { whatsapp: { on: true }, email: { on: false } } } },
    numbers: { stockFloor: 20, digestEvery: 10, pauseMinutes: 60, dailyCap: 10, quietStart: "20:00", quietEnd: "09:00", cronTime: "08:00" },
  },
}

describe("parseClockConfig", () => {
  it("reads kun's document", () => expect(parseClockConfig(doc)).toEqual(config))
  it("is null on anything missing or wrong, so nothing sends", () => {
    for (const bad of [
      null,
      {},
      { error: "unauthorized" },
      { config: { brands: {}, numbers: doc.config.numbers } },
      { config: { ...doc.config, numbers: { ...doc.config.numbers, dailyCap: "10" } } },
      { config: { ...doc.config, numbers: { ...doc.config.numbers, digestEvery: 0 } } },
      { config: { ...doc.config, numbers: { ...doc.config.numbers, quietEnd: "9am" } } },
    ])
      expect(parseClockConfig(bad)).toBeNull()
  })
})

describe("isQuiet wraps midnight", () => {
  it.each([
    ["2026-12-18T06:59:00Z", true], // 08:59
    ["2026-12-18T07:00:00Z", false], // 09:00
    ["2026-12-18T17:59:00Z", false], // 19:59
    ["2026-12-18T18:00:00Z", true], // 20:00
    ["2026-12-18T23:00:00Z", true], // 01:00
  ])("%s → %s", (iso, want) => expect(isQuiet(new Date(iso), config, tz)).toBe(want))
})

describe("localStep", () => {
  const base = {
    now: noon,
    tz,
    config,
    paused: false,
    action: { kind: "draw", id: "c1" } as const,
    finishedAt: null,
    lastSend: null,
  }
  it("sends when nothing holds it", () => expect(localStep(base)).toEqual({ do: "send" }))
  it.each([
    ["paused here", { paused: true }],
    ["no settings", { config: null }],
    ["switched off", { config: { ...config, on: false } }],
    ["quiet hours", { now: new Date("2026-12-18T20:00:00Z") }],
    ["no policy", { action: { kind: "refuse", why: "no policy" } as const }],
    ["too soon after the last one", { lastSend: noon.getTime() - 60_000 }],
  ])("waits: %s", (_n, over) => expect(localStep({ ...base, ...over }).do).toBe("wait"))
  it("sends again once the gap has passed", () =>
    expect(localStep({ ...base, lastSend: noon.getTime() - JITTER_MAX_MS - 1 }).do).toBe("send"))
  it("pauses after a finished cohort, then digests it, at night too", () => {
    const done = { ...base, action: { kind: "refuse", id: "c1", why: "Checkpoint" } as const }
    const t = noon.getTime()
    expect(localStep({ ...done, finishedAt: t - 59 * 60_000 }).do).toBe("wait")
    expect(localStep({ ...done, finishedAt: t - 60 * 60_000 })).toEqual({ do: "digest", cohort: "c1" })
    expect(localStep({ ...done, now: new Date("2026-12-18T21:00:00Z"), finishedAt: t })).toEqual({ do: "digest", cohort: "c1" })
  })
})

describe("lineStep", () => {
  const base = { now: noon, config, line, linked: true, sentToday: 0, receipts: [] as LineReceipt[] }
  it("sends on the line's real reply", () => expect(lineStep(base)).toEqual({ do: "send" }))
  it("asks for a person when the line is not linked", () =>
    expect(lineStep({ ...base, linked: false })).toMatchObject({ do: "wait", needsPerson: true }))
  it("waits when paused, outside the line's hours, or at either cap", () => {
    expect(lineStep({ ...base, line: { ...line, paused: true } }).do).toBe("wait")
    expect(lineStep({ ...base, now: new Date("2026-12-18T18:00:00Z") }).do).toBe("wait")
    expect(lineStep({ ...base, sentToday: 10 }).do).toBe("wait")
    expect(lineStep({ ...base, line: { ...line, sentToday: 10 } }).do).toBe("wait")
    expect(lineStep({ ...base, config: { ...config, dailyCap: 3 }, sentToday: 3 }).do).toBe("wait")
    expect(lineStep({ ...base, line: { ...line, dailyCap: 3 }, sentToday: 3 }).do).toBe("wait")
    expect(lineStep({ ...base, sentToday: 9 }).do).toBe("send")
  })
})

describe("failureBrake", () => {
  const r = (...s: LineReceipt["status"][]) => s.map((status, i) => ({ messageId: `m${i}`, status, at: "" }))
  it("stops on an early failure or a third one", () => {
    expect(failureBrake(r("failed"))).not.toBeNull()
    expect(failureBrake(r("read", "failed"))).not.toBeNull()
    expect(failureBrake(r("read", "read", "failed", "failed"))).toBeNull()
    expect(failureBrake(r("read", "failed", "failed", "failed"))).not.toBeNull()
    expect(failureBrake([])).toBeNull()
  })
})

describe("the gap", () => {
  it("is 3–7 minutes, varies, and is the same on every run", () => {
    const gaps = Array.from({ length: 200 }, (_, i) => gapAfter(1_797_000_000_000 + i * 317_000))
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(JITTER_MIN_MS)
    expect(Math.max(...gaps)).toBeLessThanOrEqual(JITTER_MAX_MS)
    expect(new Set(gaps).size).toBeGreaterThan(150)
    expect(gapAfter(123)).toBe(gapAfter(123))
  })
})

const row = (id: string, status: LedgerRow["status"], at = "2026-12-18T08:00:00Z"): LedgerRow => ({
  companyId: id,
  name: id,
  lane: "whatsapp",
  seg: "sd-C",
  to: "",
  variant: "wa-ar@7",
  at,
  status,
  events: status === "sent" ? [{ at, kind: "touch", touch: 1, transport: "line" }] : [{ at, kind: "note", note: "bad_number" }],
})

describe("a refused school does not hold its cohort open", () => {
  const p = { wave: "c1", size: 3 } as Proposal
  const act = (rows: LedgerRow[]) => nextCohortAction([cohortInfo(p, rows)], { ok: true })
  it("counts it as settled", () => {
    expect(act([row("a", "sent"), row("b", "failed")])).toEqual({ kind: "continue", id: "c1", remaining: 1 })
    expect(act([row("a", "sent"), row("b", "failed"), row("c", "sent")])).toMatchObject({ kind: "refuse", id: "c1" })
  })
  it("is never the last send", () => {
    expect(lastLineSend([row("b", "failed")])).toBeNull()
    expect(lastLineSend([row("a", "sent"), row("b", "failed", "2026-12-18T09:00:00Z")])).toBe(Date.parse("2026-12-18T08:00:00Z"))
  })
})

describe("nextVersion", () => {
  const openers = [{ id: "wa-ar@7", bodyHash: "h" }]
  it("writes v1 and v2 after the first cohort, one more after each, none twice", () => {
    const first = nextVersion(null, "c1", openers, ["keep"], noon)
    expect(first.map((v) => [v.version, v.fromCohort])).toEqual([[1, null], [2, "c1"]])
    expect(nextVersion(first[1], "c1", openers, [], noon)).toEqual([])
    expect(nextVersion(first[1], "c2", openers, [], noon).map((v) => v.version)).toEqual([3])
  })
})
