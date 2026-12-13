import { describe, expect, it } from "vitest"

import { editVariant } from "@/lib/funnel/edit"
import {
  approveProposal,
  buildProposal,
  checkApproval,
} from "@/lib/funnel/proposal"
import type { Variant } from "@/lib/funnel/waves"

const env = { deck: "https://x/deck.pdf" }
const v: Variant = {
  id: "wa-ar@6",
  lane: "whatsapp",
  lang: "ar",
  active: true,
  parent: null,
  createdAt: "2026-12-08",
  body: ["hello {school}", "{video}"],
}
const row = {
  companyId: "c1",
  lane: "whatsapp" as const,
  segment: "",
  variantId: v.id,
}
const draft = () => buildProposal("w1", [row], [v], env)
const edit = (over: Partial<Parameters<typeof editVariant>[0]> = {}) =>
  editVariant({
    id: v.id,
    text: "salam {school}\n{video}",
    variants: [v],
    proposals: [draft()],
    sent: new Set<string>(),
    env,
    ...over,
  })

describe("editVariant", () => {
  it("edits an unsent version in place, so the next yes covers the new words", () => {
    const out = edit()
    expect(out.variantId).toBe("wa-ar@6")
    expect(out.variants[0].body).toEqual(["salam {school}", "{video}"])
    const yes = approveProposal(out.proposals[0], "a")
    expect(checkApproval(yes, "c1", out.variants, env).ok).toBe(true)
  })

  it("gives a sent version a successor and moves the waiting wave to it", () => {
    const out = edit({ sent: new Set([v.id]) })
    expect(out.variantId).toBe("wa-ar@7")
    expect(out.variants).toMatchObject([
      { id: "wa-ar@6", active: false, body: v.body },
      { id: "wa-ar@7", active: true, parent: "wa-ar@6" },
    ])
    expect(out.proposals[0].rows[0].variantId).toBe("wa-ar@7")
    const yes = approveProposal(out.proposals[0], "a")
    expect(checkApproval(yes, "c1", out.variants, env).ok).toBe(true)
  })

  it("leaves an approved wave on what it approved", () => {
    const approved = approveProposal(draft(), "a")
    const out = edit({ proposals: [approved] })
    expect(out.kept).toEqual(["w1"])
    expect(out.proposals).toEqual([])
    expect(checkApproval(approved, "c1", out.variants, env).ok).toBe(true)
  })

  it("refuses an empty message and a placeholder nothing fills", () => {
    expect(() => edit({ text: "  " })).toThrow("empty")
    expect(() => edit({ text: "hi {name}" })).toThrow("{name}")
  })
})
