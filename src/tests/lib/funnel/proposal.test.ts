import { describe, expect, it } from "vitest"

import {
  approveProposal,
  bodyHash,
  buildProposal,
  checkApproval,
  checkFollowUp,
  nextWaveId,
  supersedeProposal,
} from "@/lib/funnel/proposal"
import { renderVariant, type Variant } from "@/lib/funnel/waves"

const v: Variant = {
  id: "wa-ar@2",
  lane: "whatsapp",
  lang: "ar",
  active: true,
  parent: null,
  createdAt: "2026-12-02",
  body: ["مرحبا {school}", "{video}"],
}
const env = (url: string) => ({
  deck: "https://d/x.pdf",
  media: { video: { id: "p", url } },
})
const rows = [
  { companyId: "c1", lane: "whatsapp" as const, segment: "sd-A", variantId: "wa-ar@2" },
]

describe("wave gate", () => {
  it("refuses an unapproved wave, a stranger, and a missing proposal", () => {
    const p = buildProposal("w2", rows, [v], env("https://v/1.mp4"))
    expect(checkApproval(null, "c1", [v], env("x")).ok).toBe(false)
    expect(checkApproval(p, "c1", [v], env("https://v/1.mp4")).ok).toBe(false)
    const a = approveProposal(p, "owner")
    expect(checkApproval(a, "c1", [v], env("https://v/1.mp4")).ok).toBe(true)
    expect(checkApproval(a, "zz", [v], env("https://v/1.mp4")).ok).toBe(false)
  })
  it("swapping the video or editing the text invalidates the approval", () => {
    const a = approveProposal(
      buildProposal("w2", rows, [v], env("https://v/1.mp4")),
      "owner"
    )
    expect(checkApproval(a, "c1", [v], env("https://v/2.mp4")).ok).toBe(false)
    expect(
      checkApproval(a, "c1", [{ ...v, body: ["غيّرنا"] }], env("https://v/1.mp4")).ok
    ).toBe(false)
  })
  it("a variant's own video overrides the registry's", () => {
    const own = { ...v, video: { id: "t", url: "https://v/test.mp4" } }
    expect(bodyHash(own, env("https://v/1.mp4"))).not.toBe(
      bodyHash(v, env("https://v/1.mp4"))
    )
  })
})

describe("the phone in the signature", () => {
  const signed = { ...v, body: ["hi {school}", "sales@x · {phone} · x.com"] }
  const at = (phone?: string) => ({ ...env("https://v/1.mp4"), phone })

  it("is part of the yes: a computer without it, or with another, sends nothing", () => {
    const a = approveProposal(buildProposal("w2", rows, [signed], at("+000 1")), "owner")
    expect(checkApproval(a, "c1", [signed], at("+000 1")).ok).toBe(true)
    expect(checkApproval(a, "c1", [signed], at()).ok).toBe(false)
    expect(checkApproval(a, "c1", [signed], at("+000 2")).ok).toBe(false)
  })
  it("is written in the text, and leaves no gap when there is none", () => {
    const ctx = { school: "S", deck: "d" }
    expect(renderVariant(signed, { ...ctx, phone: "+000 1" }).text).toContain("sales@x · +000 1 · x.com")
    expect(renderVariant(signed, ctx).text).toContain("sales@x · x.com")
  })
})

describe("follow-up hashes", () => {
  const f: Variant = {
    ...v,
    id: "wa-ar-f2@1",
    touch: 2,
    body: ["أعود إلى {school}", "{video}"],
  }
  const all = [v, f]
  const e = env("https://v/1.mp4")

  it("the proposal records the touch-2 hash; an opener is not one", () => {
    const p = buildProposal("w2", rows, all, e)
    expect(p.followUps?.map((x) => x.id)).toEqual(["wa-ar-f2@1"])
    expect(p.followUps?.[0].bodyHash).toBe(bodyHash(f, e))
  })
  it("approval covers the follow-up; an edit after the yes is refused", () => {
    const a = approveProposal(buildProposal("w2", rows, all, e), "owner")
    const ok = checkFollowUp(a, "c1", 2, all, e)
    expect(ok.ok && ok.variant.id).toBe("wa-ar-f2@1")
    const edited = [v, { ...f, body: ["غيّرنا"] }]
    const bad = checkFollowUp(a, "c1", 2, edited, e)
    expect(bad.ok).toBe(false)
    expect(!bad.ok && bad.why).toMatch(/changed since approval/)
    expect(checkFollowUp(a, "c1", 2, all, env("https://v/2.mp4")).ok).toBe(false)
  })
  it("refuses unapproved waves, strangers, and templates added after the yes", () => {
    const p = buildProposal("w2", rows, [v], e)
    const a = approveProposal(p, "owner")
    expect(checkFollowUp(buildProposal("w2", rows, all, e), "c1", 2, all, e).ok).toBe(false)
    expect(checkFollowUp(a, "c1", 2, all, e).ok).toBe(false) // f never approved
    expect(checkFollowUp(null, "c1", 2, all, e).ok).toBe(false)
    const b = approveProposal(buildProposal("w2", rows, all, e), "owner")
    expect(checkFollowUp(b, "zz", 2, all, e).ok).toBe(false)
    expect(checkFollowUp(b, "c1", 3, all, e).ok).toBe(false) // no touch-3 template
  })
  it("a follow-up is never drawn as an opener", async () => {
    const { chooseVariant } = await import("@/lib/funnel/waves")
    expect(chooseVariant("c1", "whatsapp", all, new Map()).id).toBe("wa-ar@2")
  })
})

describe("order, score and supersede", () => {
  const e = env("https://v/1.mp4")
  it("records the draw order (top by default) and keeps the row score", () => {
    expect(buildProposal("w2", rows, [v], e).order).toBe("top")
    const scored = [{ ...rows[0], score: 12 }]
    const p = buildProposal("w2", scored, [v], e, new Date(), "bottom")
    expect(p.order).toBe("bottom")
    expect(p.rows[0].score).toBe(12)
  })
  it("score and order do not touch the approval hash", () => {
    const a = approveProposal(
      buildProposal("w2", [{ ...rows[0], score: 3 }], [v], e, new Date(), "spread"),
      "owner"
    )
    expect(checkApproval(a, "c1", [v], e).ok).toBe(true)
    expect(a.approved?.bodyHashes["wa-ar@2"]).toBe(bodyHash(v, e))
  })
  it("a superseded proposal cannot be approved, sent or followed up", () => {
    const p = buildProposal("w2", rows, [v], e)
    const a = approveProposal(p, "owner")
    const s = supersedeProposal(a)
    expect(s.superseded).toBe(true)
    const g = checkApproval(s, "c1", [v], e)
    expect(!g.ok && g.why).toMatch(/superseded/)
    expect(checkFollowUp(s, "c1", 2, [v], e).ok).toBe(false)
    expect(() => approveProposal(supersedeProposal(p), "owner")).toThrow(/superseded/)
  })
})

describe("nextWaveId", () => {
  it("starts at w1", () => {
    expect(nextWaveId([])).toBe("w1")
  })
  it("skips an id held by an unsent or superseded proposal", () => {
    // w1 was sent; w2 was drafted, approved, then superseded without a ledger.
    expect(nextWaveId(["w1", "w1", "w2"])).toBe("w3")
  })
  it("ignores cohort ids and test waves", () => {
    expect(nextWaveId(["w1", "c1", "e2e-0928"])).toBe("w2")
  })
})
