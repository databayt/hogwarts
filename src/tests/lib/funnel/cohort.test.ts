import { describe, expect, it } from "vitest"

import {
  buildPolicy,
  checkPolicy,
  digestCohort,
  issueSummary,
  nextCohortAction,
  nextCohortId,
  sentCount,
  stampCohort,
  type CohortInfo,
} from "@/lib/funnel/cohort"
import { buildProposal, checkApproval } from "@/lib/funnel/proposal"
import type { LedgerRow, Variant } from "@/lib/funnel/waves"

const v: Variant = {
  id: "wa-ar@2",
  lane: "whatsapp",
  lang: "ar",
  active: true,
  parent: null,
  createdAt: "2026-12-02",
  body: ["مرحبا {school}", "{video}"],
}
const fu: Variant = { ...v, id: "wa-ar-t2@1", touch: 2, body: ["متابعة {school}"] }
const env = (url = "https://v/1.mp4") => ({
  deck: "https://d/x.pdf",
  media: { video: { id: "p", url } },
})
const now = new Date("2026-12-11T10:00:00Z")

describe("policy hash match", () => {
  const pol = buildPolicy([v, fu], env(), "abdout", now)
  it("records order, lane, size, variants with film, follow-ups", () => {
    expect(pol).toMatchObject({ order: "bottom", lane: "whatsapp", cohortSize: 10 })
    expect(pol.variants).toEqual([
      { id: "wa-ar@2", bodyHash: expect.any(String), film: "https://v/1.mp4" },
    ])
    expect(pol.followUps.map((f) => f.id)).toEqual(["wa-ar-t2@1"])
  })
  it("matches while nothing moved", () => {
    expect(checkPolicy(pol, [v, fu], env()).ok).toBe(true)
  })
  it("refuses a missing policy", () => {
    expect(checkPolicy(null, [v], env())).toMatchObject({ ok: false })
  })
  it("refuses when the text, the film, a follow-up or a new variant changed", () => {
    for (const [vs, e] of [
      [[{ ...v, body: ["غيّرنا"] }, fu], env()],
      [[v, fu], env("https://v/2.mp4")],
      [[v, { ...fu, body: ["x"] }], env()],
      [[v, fu, { ...v, id: "wa-ar@3" }], env()],
    ] as const) {
      const c = checkPolicy(pol, [...vs], e)
      expect(c.ok).toBe(false)
      if (!c.ok) expect(c.why).toContain("--approve-policy")
    }
  })
  it("an inactive new variant does not stale it", () => {
    expect(checkPolicy(pol, [v, fu, { ...v, id: "wa-ar@3", active: false }], env()).ok).toBe(true)
  })
  it("a stamped cohort passes the unchanged per-row gate, and fails it after a change", () => {
    const rows = [{ companyId: "k1", lane: "whatsapp" as const, segment: "sd-C", variantId: "wa-ar@2" }]
    const p = stampCohort(buildProposal("c1", rows, [v, fu], env(), now, "bottom"), pol, now)
    expect(p.approved?.by).toBe("policy:abdout")
    expect(p.cohort).toBe(true)
    expect(checkApproval(p, "k1", [v, fu], env()).ok).toBe(true)
    expect(checkApproval(p, "k1", [{ ...v, body: ["x"] }, fu], env()).ok).toBe(false)
  })
  it("refuses to stamp a cohort that uses a variant outside the policy", () => {
    const other = { ...v, id: "wa-ar@3" }
    const rows = [{ companyId: "k1", lane: "whatsapp" as const, segment: "sd-C", variantId: "wa-ar@3" }]
    expect(() =>
      stampCohort(buildProposal("c1", rows, [v, other], env(), now), pol, now)
    ).toThrow(/outside the policy/)
  })
})

describe("cohort state machine", () => {
  const ok = { ok: true } as const
  const c = (id: string, sent: number, resumed = false, extra: Partial<CohortInfo> = {}): CohortInfo => ({
    id,
    target: 10,
    sent,
    resumed,
    ...extra,
  })
  it.each([
    ["no cohort yet draws c1", [], ok, { kind: "draw", id: "c1" }],
    ["a partial cohort continues", [c("c1", 4)], ok, { kind: "continue", id: "c1", remaining: 6 }],
    ["drawn, nothing sent, continues", [c("c1", 0)], ok, { kind: "continue", id: "c1", remaining: 10 }],
    ["10 sent, not resumed, refuses", [c("c1", 10)], ok, { kind: "refuse", id: "c1" }],
    ["10 sent and resumed draws c2", [c("c1", 10, true)], ok, { kind: "draw", id: "c2" }],
    ["c2 partial continues after c1 resumed", [c("c1", 10, true), c("c2", 3)], ok, { kind: "continue", id: "c2", remaining: 7 }],
    ["c2 complete, not resumed, refuses", [c("c1", 10, true), c("c2", 10)], ok, { kind: "refuse", id: "c2" }],
    ["a short cohort (draw found 6) is complete at 6", [c("c1", 6, false, { target: 6 })], ok, { kind: "refuse", id: "c1" }],
    ["a superseded latest is ignored; ids never reuse", [c("c1", 10, true), c("c2", 0, false, { superseded: true })], ok, { kind: "draw", id: "c3" }],
  ] as const)("%s", (_n, cohorts, policy, want) => {
    expect(nextCohortAction([...cohorts], policy)).toMatchObject(want)
  })
  it("a stale or missing policy refuses everything, even a partial cohort", () => {
    const bad = { ok: false, why: "stale" } as const
    expect(nextCohortAction([], bad)).toMatchObject({ kind: "refuse" })
    expect(nextCohortAction([c("c1", 3)], bad)).toMatchObject({ kind: "refuse" })
  })
  it("the checkpoint message names the exact resume command", () => {
    const a = nextCohortAction([c("c1", 10)], ok)
    expect(a.kind === "refuse" && a.why).toContain("--resume c1 --by")
  })
  it("numbers ids by the highest, not the count", () => {
    expect(nextCohortId([{ id: "c1" }, { id: "c4" }, { id: "w9" }])).toBe("c5")
  })
})

describe("cohort digest", () => {
  const row = (id: string, kinds: string[], status: LedgerRow["status"] = "sent", note?: string): LedgerRow => ({
    companyId: id,
    name: `School ${id}`,
    lane: "whatsapp",
    seg: "sd-C",
    to: "+249000",
    variant: "wa-ar@2",
    at: "2026-12-11T10:00:00Z",
    status,
    events: kinds.map((k) => ({ at: "2026-12-11T11:00:00Z", kind: k as never, note })),
  })
  const rows = [
    row("a", ["touch", "delivered", "read", "replied"]),
    row("b", ["touch", "delivered", "read"]),
    row("c", ["touch", "delivered"]),
    row("d", ["touch"]),
    row("e", ["touch", "delivered", "opted_out"]),
    row("f", ["touch"], "failed"),
    row("g", ["touch", "delivered", "note"], "sent", "handoff to Ahmed"),
  ]
  const d = digestCohort("c1", rows, {
    scoreOf: new Map([["a", 40], ["b", 20], ["c", 20], ["d", 20], ["e", 20], ["g", 20]]),
    stageOf: new Map([["a", "DISCOVERY"], ["b", "WARM"]]),
  })
  it("counts only what was sent", () => {
    expect(sentCount(rows)).toBe(6)
    expect(d).toMatchObject({
      drawn: 7, sent: 6, failed: 1, delivered: 5, read: 2, replied: 1,
      optedOut: 1, qualified: 1, handoffs: 1,
    })
  })
  it("compares score of repliers with the silent", () => {
    expect(d.scoreVsReply).toEqual({ repliedAvg: 40, silentAvg: 20 })
  })
  it("shows cumulative rates only at n >= 10", () => {
    expect(d.cumulative).toBeNull()
    const many = Array.from({ length: 10 }, (_, i) => row(`m${i}`, ["touch", "delivered", ...(i < 2 ? ["replied"] : [])]))
    const big = digestCohort("c2", many)
    expect(big.cumulative).toEqual({ n: 10, delivered: 1, read: 0, replied: 0.2 })
  })
  it("proposes at most two changes, from the numbers", () => {
    expect(d.changes.length).toBeLessThanOrEqual(2)
    expect(d.changes.join(" ")).toMatch(/opt-out/)
    expect(digestCohort("c1", []).changes).toEqual(["Nothing sent yet: no change to propose."])
  })
  it("the issue summary holds ids and counts, no names or phones", () => {
    const t = issueSummary(d, ["a", "b"])
    expect(t).toContain("CRM ids: a, b")
    expect(t).not.toMatch(/School|\+249|handoff to/)
  })
})
