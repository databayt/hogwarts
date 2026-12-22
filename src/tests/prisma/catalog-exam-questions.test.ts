import { describe, expect, it } from "vitest"

import { examQuestions } from "../../../prisma/seeds/catalog/tree"

describe("examQuestions", () => {
  const a = { id: "a", question: "A" }
  const b = { id: "b", question: "B" }
  const bank = new Map([
    ["a", a],
    ["b", b],
  ])

  it("finds the questions a lesson quiz names by id, in its order", () => {
    expect(examQuestions({ questionIds: ["b", "a"] }, bank)).toEqual([b, a])
  })

  it("keeps the questions an exam carries itself", () => {
    expect(examQuestions({ questions: [a] }, bank)).toEqual([a])
  })

  it("skips an id no bank holds", () => {
    expect(examQuestions({ questionIds: ["gone", "a"] }, bank)).toEqual([a])
  })
})
