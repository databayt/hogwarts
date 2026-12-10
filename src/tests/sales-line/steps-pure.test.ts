// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import { describe, expect, it } from "vitest"

import {
  MIN_ANNUAL_SAR,
  MINIMUM_STUDENTS,
  RATE_SAR_PER_STUDENT_YEAR,
} from "@/components/saas-marketing/pricing/rates"
import { stablePrompt, volatilePrompt } from "@/components/sales-agent/prompt"
import {
  asksIfBot,
  BURST_QUIET_MS,
  burstQuietLeft,
  decideInbound,
  extractAnswer,
  fromMeIsHuman,
  groupBurst,
  handoffTrigger,
  isStop,
  mergeQualify,
  nextQuestion,
  ownsBurst,
  parseReply,
  qualifyComplete,
  qualifyScore,
  replyLines,
} from "@/components/sales-agent/steps-pure"

describe("isStop", () => {
  it.each([
    "STOP",
    "stop",
    "Please stop.",
    "stop messaging me",
    "unsubscribe",
    "remove me from the list",
    "don't message me again",
    "leave me alone",
    "إيقاف",
    "ايقاف",
    "الغاء",
    "إلغاء الاشتراك",
    "توقف",
    "من فضلك توقفوا",
    "لا ترسلوا لنا",
    "لا تراسلنا مرة اخرى",
  ])("%s", (text) => {
    expect(isStop(text)).toBe(true)
  })

  it.each([
    "Did the system stop working?",
    "هل توقف النظام عن العمل؟",
    "how much does it cost",
    "نعم أرسل لي التفاصيل",
    "we cancel nothing, tell me more",
    "عندنا 300 طالب",
    "",
  ])("a sentence that only mentions it is not an opt-out: %s", (text) => {
    expect(isStop(text)).toBe(false)
  })

  it("reads Arabic-Indic digits and diacritics the same", () => {
    expect(isStop("إِيقَاف")).toBe(true)
  })
})

describe("handoffTrigger", () => {
  it.each([
    ["can I get a discount?", "discount"],
    ["السعر غالي، فيه تخفيض؟", "discount"],
    ["we need to review the contract with our lawyer", "contract"],
    ["أرسلوا لي العقد", "contract"],
    ["send me the IBAN", "payment"],
    ["دفعت أمس، هذا الإيصال", "payment"],
    ["this is a scam, how did you get my number", "anger"],
    ["أنتم مزعجون جدا", "anger"],
    ["can I talk to a real person?", "human"],
    ["كلمني من فضلك", "human"],
  ])("%s → %s", (text, reason) => {
    expect(handoffTrigger(text)).toBe(reason)
  })

  it("lets ordinary questions through", () => {
    expect(handoffTrigger("كم سعر الاشتراك لمدرسة 300 طالب؟")).toBeNull()
    expect(handoffTrigger("what does the free month include?")).toBeNull()
    expect(handoffTrigger("هل يعمل على الجوال؟")).toBeNull()
  })

  it("anger outranks everything else it mentions", () => {
    expect(handoffTrigger("this is spam, I want a discount")).toBe("anger")
  })
})

describe("asksIfBot", () => {
  it("catches a sincere question in both languages", () => {
    expect(asksIfBot("are you a bot?")).toBe(true)
    expect(asksIfBot("هل انت بوت؟")).toBe(true)
    expect(asksIfBot("how many students per class")).toBe(false)
  })
})

describe("qualify extraction", () => {
  it("a bare number answers the student question", () => {
    expect(extractAnswer("students", "٣٠٠")).toEqual({ studentCount: 300 })
    expect(extractAnswer("students", "about 1,200 students")).toEqual({
      studentCount: 1200,
    })
    expect(extractAnswer("students", "عندنا 450 طالب")).toEqual({
      studentCount: 450,
    })
  })

  it("a bare number is not a count when we asked something else", () => {
    expect(extractAnswer("system", "we started in 2015")).toEqual({
      currentSystem: "we started in 2015",
    })
  })

  it("reads the current system", () => {
    expect(extractAnswer("system", "ما عندنا شيء")).toEqual({
      currentSystem: "none",
    })
    expect(extractAnswer("system", "نستخدم اكسل")).toEqual({
      currentSystem: "excel",
    })
    expect(extractAnswer("system", "كله ورق")).toEqual({
      currentSystem: "paper",
    })
    expect(extractAnswer("system", "SchoolPro")).toEqual({
      currentSystem: "SchoolPro",
    })
  })

  it("reads who decides", () => {
    expect(extractAnswer("decider", "أنا")).toEqual({ decisionMaker: "self" })
    expect(extractAnswer("decider", "the school owner and the board")).toEqual({
      decisionMaker: "the school owner and the board",
    })
  })

  it("walks the questions in order and completes after three", () => {
    let q = {}
    expect(nextQuestion(q)).toBe("students")
    q = mergeQualify(q, { studentCount: 300 })
    expect(nextQuestion(q)).toBe("system")
    q = mergeQualify(q, { currentSystem: "excel" })
    expect(nextQuestion(q)).toBe("decider")
    expect(qualifyComplete(q)).toBe(false)
    q = mergeQualify(q, { decisionMaker: "owner" })
    expect(qualifyComplete(q)).toBe(true)
  })

  it("scores 0-100 from the answers", () => {
    expect(qualifyScore({})).toBe(0)
    expect(
      qualifyScore({
        studentCount: 300,
        currentSystem: "none",
        decisionMaker: "self",
        trialRequested: true,
      })
    ).toBe(100)
    expect(qualifyScore({ studentCount: 40 })).toBe(20)
    expect(
      qualifyScore({
        studentCount: 40,
        currentSystem: "SchoolPro",
        decisionMaker: "committee",
      })
    ).toBe(45)
  })

  it("an undefined update never erases an answer", () => {
    const q = mergeQualify(
      { studentCount: 300 },
      { studentCount: undefined, currentSystem: "excel" }
    )
    expect(q.studentCount).toBe(300)
    expect(q.qualifyScore).toBe(65)
  })
})

describe("parseReply (the model's state line)", () => {
  it("strips the tag and returns the updates", () => {
    const r = parseReply(
      "تمام، شكرًا.\nكم طالب عندكم؟\n[[state: students=320; system=Excel; ask=decider; trial=yes]]"
    )
    expect(r.text).toBe("تمام، شكرًا.\nكم طالب عندكم؟")
    expect(r.update).toEqual({
      studentCount: 320,
      currentSystem: "Excel",
      asked: "decider",
      trialRequested: true,
    })
    expect(r.handoff).toBeNull()
  })

  it("takes a hand-off reason and ignores an invented one", () => {
    expect(parseReply("ok [[state: handoff=discount]]").handoff).toBe(
      "discount"
    )
    expect(parseReply("ok [[state: handoff=whatever]]").handoff).toBeNull()
  })

  it("never lets the tag's values carry control characters or run long", () => {
    const r = parseReply(`x [[state: decider=${"a".repeat(300)}]]`)
    expect(r.update.decisionMaker!.length).toBe(80)
  })

  it("a reply with no tag is just text", () => {
    expect(parseReply("hello")).toEqual({
      text: "hello",
      update: {},
      handoff: null,
    })
  })

  it("keeps a reply to at most three lines", () => {
    expect(replyLines("a\nb\nc\nd\ne")).toEqual(["a", "b", "c d e"])
  })
})

describe("burst grouping", () => {
  const t0 = new Date("2026-12-10T10:00:00Z")
  const at = (s: number) => new Date(t0.getTime() + s * 1000)

  it("waits until the chat has been quiet", () => {
    const lines = [
      { id: "a", text: "hi", arrivedAt: at(0) },
      { id: "b", text: "one more", arrivedAt: at(8) },
    ]
    expect(burstQuietLeft(lines, at(10))).toBe(BURST_QUIET_MS - 2000)
    expect(burstQuietLeft(lines, at(8 + BURST_QUIET_MS / 1000))).toBe(0)
  })

  it("joins the lines in order, counts a redelivery once, drops empties", () => {
    const g = groupBurst([
      { id: "b", text: "كم السعر", arrivedAt: at(5) },
      { id: "a", text: "السلام عليكم", arrivedAt: at(1) },
      { id: "a", text: "السلام عليكم", arrivedAt: at(1) },
      { id: "c", text: "  ", arrivedAt: at(6) },
    ])
    expect(g.ids).toEqual(["a", "b", "c"])
    expect(g.text).toBe("السلام عليكم\nكم السعر")
  })

  it("only the newest line's run owns the burst", () => {
    expect(ownsBurst("b", "b")).toBe(true)
    expect(ownsBurst("a", "b")).toBe(false)
    expect(ownsBurst("a", null)).toBe(false)
  })
})

describe("who answers (decideInbound)", () => {
  const base = {
    text: "كم السعر؟",
    mode: "agent",
    optedOut: false,
    paused: false,
  }

  it("answers an ordinary question", () => {
    expect(decideInbound(base).decision).toBe("answer")
  })

  it("a person typing on the phone pauses the agent in that chat", () => {
    expect(fromMeIsHuman(false)).toBe(true) // an id we never recorded = typed by a person
    expect(fromMeIsHuman(true)).toBe(false) // our own echo
    expect(decideInbound({ ...base, mode: "human" }).decision).toBe(
      "skip-human"
    )
  })

  it("STOP wins over a paused line and a human-owned chat", () => {
    expect(
      decideInbound({ ...base, text: "STOP", paused: true, mode: "human" })
        .decision
    ).toBe("stop")
  })

  it("a STOP among a burst's lines counts even when the joined text does not read as one", () => {
    const lines = ["السلام عليكم", "إيقاف"]
    expect(isStop(lines.join("\n"))).toBe(false)
    expect(
      decideInbound({ ...base, text: lines.join("\n"), lines }).decision
    ).toBe("stop")
  })

  it("an opted-out chat is silent, even for a second STOP", () => {
    expect(
      decideInbound({ ...base, text: "STOP", optedOut: true }).decision
    ).toBe("skip-opted")
  })

  it("a paused line answers nothing automatic", () => {
    expect(decideInbound({ ...base, paused: true }).decision).toBe(
      "skip-paused"
    )
  })

  it("a hand-off trigger skips the model", () => {
    expect(decideInbound({ ...base, text: "نريد خصم" })).toEqual({
      decision: "handoff",
      reason: "discount",
    })
  })
})

describe("the prompt carries the approved offer, and only that", () => {
  const p = stablePrompt()

  it("quotes rates.ts", () => {
    expect(p).toContain(`${RATE_SAR_PER_STUDENT_YEAR} SAR per student`)
    expect(p).toContain(`${MIN_ANNUAL_SAR.toLocaleString("en-US")} SAR`)
    expect(p).toContain(`${MINIMUM_STUDENTS} students`)
    expect(p).toMatch(/4 equal instalments/)
    expect(p).toMatch(/first 1 month/)
  })

  it("is byte-stable (it is cached) and the volatile block holds the chat's state", () => {
    expect(stablePrompt()).toBe(p)
    const v = volatilePrompt({
      qualify: { studentCount: 300 },
      firstReply: true,
      asksIfBot: false,
      lang: "ar",
    })
    expect(v).toContain("film_sent: false")
    expect(v).toContain("students=300")
    expect(v).toContain("next_question: system")
  })
})
