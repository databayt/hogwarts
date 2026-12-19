import { describe, expect, it } from "vitest"

import { sentFolder, within } from "../../../../scripts/funnel/sent-copy"

describe("the copy in Sent", () => {
  it("uses the flagged folder, then a well-known name, else none", () => {
    expect(sentFolder([{ path: "Sent" }, { path: "Gesendet", specialUse: "\\Sent" }])).toBe("Gesendet")
    expect(sentFolder([{ path: "INBOX" }, { path: "INBOX.Sent Items" }])).toBe("INBOX.Sent Items")
    expect(sentFolder([{ path: "INBOX" }, { path: "Presented" }])).toBeNull()
  })

  it("gives up on a server that never answers", async () => {
    await expect(within(20, new Promise(() => {}))).rejects.toThrow("no answer")
    await expect(within(1000, Promise.resolve(7))).resolves.toBe(7)
  })
})
