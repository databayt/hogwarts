import { describe, expect, it } from "vitest"

import {
  approveProposal,
  bodyHash,
  buildProposal,
  checkApproval,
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
