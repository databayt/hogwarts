import { describe, expect, it } from "vitest"

import { classifySchoolReply, matchSender } from "@/lib/funnel/reply"

import { parsedToMail } from "../../../scripts/funnel/imap-read"
import {
  defaultMailbox,
  isSalesMailbox,
  NOT_CONNECTED,
} from "../../../scripts/funnel/mailbox"
import {
  chooseTransport,
  fromFor,
  resolveTransport,
  transportFlag,
} from "../../../scripts/funnel/send"

describe("funnel transport choice", () => {
  it("defaults to smtp when the sales@ password is present, resend otherwise", () => {
    expect(chooseTransport("", true)).toBe("smtp")
    expect(chooseTransport("", false)).toBe("resend")
  })

  it("an explicit --transport wins over the Keychain", () => {
    expect(chooseTransport("resend", true)).toBe("resend")
    expect(chooseTransport("smtp", false)).toBe("smtp")
    expect(chooseTransport("bogus", true)).toBe("smtp")
  })

  it("reads --transport from argv without touching the Keychain", () => {
    const argv = ["node", "tick.ts", "--transport=resend"]
    expect(transportFlag(argv)).toBe("resend")
    expect(resolveTransport(argv)).toBe("resend")
    expect(resolveTransport(["x", "--transport=smtp"])).toBe("smtp")
  })

  it("FUNNEL_TRANSPORT pins the route; an explicit flag still wins", () => {
    const env = { FUNNEL_TRANSPORT: " Resend " } as unknown as NodeJS.ProcessEnv
    expect(transportFlag(["x"], env)).toBe("resend")
    expect(transportFlag(["x", "--transport=smtp"], env)).toBe("smtp")
  })

  it("sends from sales@ with the bilingual display name", () => {
    expect(fromFor("ar")).toContain("<sales@databayt.org>")
    expect(fromFor("en")).toContain("<sales@databayt.org>")
    expect(fromFor("ar", "x@y.z")).toBe("x@y.z")
  })
})

describe("funnel mailbox defaults", () => {
  it("FUNNEL_MAILBOX falls back to sales@", () => {
    expect(defaultMailbox({})).toBe("sales@databayt.org")
    expect(defaultMailbox({ FUNNEL_MAILBOX: "  " })).toBe("sales@databayt.org")
    expect(defaultMailbox({ FUNNEL_MAILBOX: "old@example.com" })).toBe(
      "old@example.com"
    )
    expect(isSalesMailbox("Sales@Databayt.org")).toBe(true)
    expect(isSalesMailbox("old@example.com")).toBe(false)
  })

  it("the not-connected line names the exact Keychain item", () => {
    expect(NOT_CONNECTED).toBe(
      "sales@ is not connected: add the Keychain item privateemail-imap / sales@databayt.org"
    )
  })
})

describe("IMAP message → classify input", () => {
  const parsed = (over: Record<string, unknown>) =>
    ({
      from: { text: "", value: [{ name: "Head Office", address: "Office@School.example" }] },
      subject: " Re: Balqalam ",
      date: new Date("2026-12-05T08:30:00Z"),
      text: "Yes, please send details.\n\nOn Mon, you wrote:\n> hello",
      ...over,
    }) as never

  it("maps from/subject/date/body into the Mail shape", () => {
    const m = parsedToMail(parsed({}))
    expect(m).toEqual({
      from: "Head Office <Office@School.example>",
      subject: "Re: Balqalam",
      date: "2026-12-05T08:30:00.000Z",
      body: "Yes, please send details.\n\nOn Mon, you wrote:\n> hello",
    })
  })

  it("feeds the same classifier and sender matcher as Mail.app mail", () => {
    const m = parsedToMail(parsed({}))
    expect(classifySchoolReply(m)).toBe("reply")
    const hit = matchSender(m.from, new Date(m.date), [
      {
        companyId: "c1",
        email: "office@school.example",
        at: "2026-12-04T08:00:00.000Z",
      },
    ])
    expect(hit?.companyId).toBe("c1")
  })

  it("an opt-out is judged on the new text only", () => {
    const m = parsedToMail(parsed({ text: "إيقاف\n\n> quoted history" }))
    expect(classifySchoolReply(m)).toBe("opt_out")
  })

  it("tolerates a missing date and sender name", () => {
    const m = parsedToMail(
      parsed({ date: undefined, from: { text: "a@b.c", value: [] } }),
      new Date("2026-12-05T00:00:00Z")
    )
    expect(m.from).toBe("a@b.c")
    expect(m.date).toBe("2026-12-05T00:00:00.000Z")
  })
})
