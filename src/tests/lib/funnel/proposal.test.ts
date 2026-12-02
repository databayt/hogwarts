import { describe, expect, it } from "vitest"

import {
  approveProposal,
  bodyHash,
  buildProposal,
  checkApproval,
  checkFollowUp,
} from "@/lib/funnel/proposal"
import type { Variant } from "@/lib/funnel/waves"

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
